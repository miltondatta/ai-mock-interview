import { NextRequest, NextResponse } from "next/server";
import { clerkClient } from "@clerk/nextjs/server";
import { api } from "@/convex/_generated/api";
import { recordUserAudit } from "@/lib/adminAudit";
import { getAdminSession, getConvexClient } from "@/lib/adminAuth";
import {
  clerkErrorMessage,
  findClerkUserByEmail,
  getAdminUserDirectory,
  splitName,
} from "@/lib/adminUsers";

export const dynamic = "force-dynamic";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// GET /api/admin/users - merged user directory (Convex users + Clerk identity).
export async function GET() {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });

  try {
    const users = await getAdminUserDirectory(session.token);
    return NextResponse.json({ users });
  } catch (e) {
    console.error("Admin user directory failed:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "Unable to load users. Please try again." }, { status: 500 });
  }
}

// POST /api/admin/users - create a user: one Clerk identity (the only
// authentication system) plus the matching Convex application record.
// Passwords go to Clerk only and are never stored in Convex.
export async function POST(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const fullName = typeof body?.fullName === "string" ? body.fullName.trim() : "";
  const email = typeof body?.email === "string" ? body.email.trim() : "";
  const phone = typeof body?.phone === "string" ? body.phone.trim() : "";
  const status = body?.status === "Suspended" ? "Suspended" : "Active";
  const signInMethod = body?.signInMethod === "password" ? "password" : "email";
  const password = typeof body?.password === "string" ? body.password : "";

  const fieldErrors: Record<string, string> = {};
  if (!fullName) fieldErrors.fullName = "Full name is required.";
  if (!email) fieldErrors.email = "Email is required.";
  else if (!EMAIL_RE.test(email)) fieldErrors.email = "Enter a valid email address.";
  if (signInMethod === "password" && password.length < 8) {
    fieldErrors.password = "Temporary password must be at least 8 characters.";
  }
  if (Object.keys(fieldErrors).length > 0) {
    return NextResponse.json({ error: "Please fix the highlighted fields.", fieldErrors }, { status: 400 });
  }

  const convex = getConvexClient();

  // Duplicate checks against both stores - never create a second identity.
  const [existingClerk, existingConvex] = await Promise.all([
    findClerkUserByEmail(email).catch(() => null),
    convex.query(api.admin.AdminFindUserByEmail, { token: session.token, email }),
  ]);
  if (existingClerk || existingConvex) {
    return NextResponse.json(
      {
        error: "A user with this email already exists.",
        fieldErrors: { email: "A user with this email already exists." },
        existingId: existingClerk?.id ?? existingConvex?._id ?? null,
      },
      { status: 409 }
    );
  }

  const { firstName, lastName } = splitName(fullName);
  let clerkUser;
  try {
    const client = await clerkClient();
    clerkUser = await client.users.createUser({
      emailAddress: [email],
      firstName,
      lastName: lastName || undefined,
      ...(signInMethod === "password" ? { password } : { skipPasswordRequirement: true }),
      banned: status === "Suspended",
    });
  } catch (e) {
    const error = clerkErrorMessage(e, "Unable to create the user in Clerk.");
    await recordUserAudit(session.token, {
      action: "User creation failed",
      summary: `Creating ${fullName} failed in Clerk: ${error}`,
      result: "Failure",
      targetLabel: fullName,
    });
    return NextResponse.json({ error }, { status: 400 });
  }

  try {
    await convex.mutation(api.admin.AdminSaveUserRecord, {
      token: session.token,
      email,
      name: fullName,
      imageUrl: clerkUser.imageUrl,
      phone: phone || undefined,
    });
  } catch (e) {
    console.error("Admin create: Convex record failed:", e instanceof Error ? e.message : e);
    await recordUserAudit(session.token, {
      action: "User created",
      summary: `Created sign-in account for ${fullName} (${status}); saving the profile record failed and will complete on first sign-in.`,
      result: "Success",
      targetId: clerkUser.id,
      targetLabel: fullName,
      metadata: [{ label: "Sign-in method", value: signInMethod === "password" ? "Temporary password" : "Email" }],
    });
    return NextResponse.json(
      {
        error:
          "The sign-in account was created, but saving the profile failed. It will be completed on the user's first sign-in; you can also edit the user to retry.",
        id: clerkUser.id,
      },
      { status: 207 }
    );
  }

  await recordUserAudit(session.token, {
    action: "User created",
    summary: `Created user ${fullName} (${status}).`,
    result: "Success",
    targetId: clerkUser.id,
    targetLabel: fullName,
    metadata: [{ label: "Sign-in method", value: signInMethod === "password" ? "Temporary password" : "Email" }],
  });
  return NextResponse.json({ ok: true, id: clerkUser.id });
}
