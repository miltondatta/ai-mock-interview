import { NextRequest, NextResponse } from "next/server";
import { clerkClient } from "@clerk/nextjs/server";
import { api } from "@/convex/_generated/api";
import { recordUserAudit } from "@/lib/adminAudit";
import { getAdminSession, getConvexClient } from "@/lib/adminAuth";
import { clerkErrorMessage, clerkFullName, resolveAdminUser, splitName } from "@/lib/adminUsers";

export const dynamic = "force-dynamic";

// PATCH /api/admin/users/:id { fullName, phone, status }
// Updates the name in Clerk (the identity source; users.CreateNewUser copies it
// to Convex on sign-in) and in the Convex user row, the phone on the existing
// profile record, and the account status via Clerk ban/unban.
// The email (sign-in identity, and the key that links Clerk to Convex data) is
// intentionally not editable here.
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });

  const { id } = await params;
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const fullName = typeof body?.fullName === "string" ? body.fullName.trim() : "";
  const phone = typeof body?.phone === "string" ? body.phone.trim() : undefined;
  const status = body?.status === "Suspended" ? "Suspended" : body?.status === "Active" ? "Active" : undefined;

  if (!fullName) {
    return NextResponse.json(
      { error: "Please fix the highlighted fields.", fieldErrors: { fullName: "Full name is required." } },
      { status: 400 }
    );
  }

  const resolved = await resolveAdminUser(id, session.token);
  if (!resolved) return NextResponse.json({ error: "User not found." }, { status: 404 });
  const { clerk, email } = resolved;

  if (clerk) {
    try {
      const client = await clerkClient();
      if (clerkFullName(clerk) !== fullName) {
        const { firstName, lastName } = splitName(fullName);
        await client.users.updateUser(clerk.id, { firstName, lastName });
      }
      if (status === "Suspended" && !clerk.banned) await client.users.banUser(clerk.id);
      if (status === "Active" && clerk.banned) await client.users.unbanUser(clerk.id);
    } catch (e) {
      const error = clerkErrorMessage(e, "Unable to update the user in Clerk.");
      await recordUserAudit(session.token, {
        action: "User update failed",
        summary: `Updating ${clerkFullName(clerk) || email} failed in Clerk: ${error}`,
        result: "Failure",
        targetId: clerk.id,
        targetLabel: clerkFullName(clerk) || email,
      });
      return NextResponse.json({ error }, { status: 400 });
    }
  } else if (status) {
    return NextResponse.json(
      { error: "This user has no sign-in account, so their status can't be changed." },
      { status: 400 }
    );
  }

  try {
    await getConvexClient().mutation(api.admin.AdminSaveUserRecord, {
      token: session.token,
      email,
      name: fullName,
      imageUrl: clerk?.imageUrl,
      phone,
    });
  } catch (e) {
    console.error("Admin update: Convex record failed:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "Unable to save the user's profile. Please try again." }, { status: 500 });
  }

  const changes: { field: string; from?: string; to?: string }[] = [];
  if (clerk && clerkFullName(clerk) !== fullName) changes.push({ field: "Full name", from: clerkFullName(clerk) || undefined, to: fullName });
  if (clerk && status && (status === "Suspended") !== Boolean(clerk.banned)) {
    changes.push({ field: "Status", from: clerk.banned ? "Suspended" : "Active", to: status });
  }
  if (phone !== undefined) changes.push({ field: "Phone", to: phone ? "Updated" : "Cleared" });
  await recordUserAudit(session.token, {
    action: "User updated",
    summary: `Updated user ${fullName}.`,
    result: "Success",
    targetId: clerk?.id ?? id,
    targetLabel: fullName,
    changes,
  });
  return NextResponse.json({ ok: true, id: clerk?.id ?? id });
}
