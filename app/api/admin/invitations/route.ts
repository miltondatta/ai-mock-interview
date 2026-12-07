import { NextRequest, NextResponse } from "next/server";
import { api } from "@/convex/_generated/api";
import { getAdminSession, getConvexClient } from "@/lib/adminAuth";
import { isValidEmail } from "@/lib/adminImport";
import { findPendingInvitation, getInvitationDirectory, sendClerkInvitation } from "@/lib/adminInvitations";
import { clerkErrorMessage, findClerkUserByEmail } from "@/lib/adminUsers";

export const dynamic = "force-dynamic";

// GET /api/admin/invitations - every Clerk invitation with its actual status,
// enriched with admin-side details (recipient name, invited by).
export async function GET() {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  try {
    const invitations = await getInvitationDirectory(session.token);
    return NextResponse.json({ invitations });
  } catch (e) {
    console.error("List invitations failed:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "Unable to load invitations. Please try again." }, { status: 500 });
  }
}

// POST /api/admin/invitations { email, fullName? } - send one invitation.
// Clerk sends the email; no password or credential is ever emailed.
export async function POST(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const email = typeof body?.email === "string" ? body.email.trim() : "";
  const fullName = typeof body?.fullName === "string" ? body.fullName.trim().slice(0, 120) : "";
  if (!isValidEmail(email)) {
    return NextResponse.json({ error: "Enter a valid email address.", fieldErrors: { email: "Enter a valid email address." } }, { status: 400 });
  }

  try {
    const [user, convexUser, pending] = await Promise.all([
      findClerkUserByEmail(email),
      getConvexClient().query(api.admin.AdminFindUserByEmail, { token: session.token, email }),
      findPendingInvitation(email),
    ]);
    if (user || convexUser) {
      return NextResponse.json(
        { error: "A user with this email already exists.", existingId: user?.id ?? convexUser?._id ?? null },
        { status: 409 }
      );
    }
    if (pending) {
      return NextResponse.json(
        { error: "A pending invitation already exists for this email. Resend it instead.", invitationId: pending.id },
        { status: 409 }
      );
    }
    const invitation = await sendClerkInvitation({
      token: session.token,
      email,
      fullName,
      invitedBy: session.username,
      origin: req.nextUrl.origin,
    });
    return NextResponse.json({ ok: true, id: invitation.id });
  } catch (e) {
    return NextResponse.json({ error: clerkErrorMessage(e, "Unable to send the invitation.") }, { status: 400 });
  }
}
