import { NextRequest, NextResponse } from "next/server";
import { clerkClient } from "@clerk/nextjs/server";
import { api } from "@/convex/_generated/api";
import { getAdminSession, getConvexClient } from "@/lib/adminAuth";
import { getClerkInvitationsByIds, sendClerkInvitation } from "@/lib/adminInvitations";
import { clerkErrorMessage, findClerkUserByEmail } from "@/lib/adminUsers";

export const dynamic = "force-dynamic";

const MAX_IDS = 100;

// POST /api/admin/invitations/resend { ids: string[] }
// Clerk has no "resend" endpoint, so a resend revokes the pending invitation
// (if still pending) and creates a fresh one for the same email - the
// recipient only ever has one valid link. Accepted and revoked invitations
// are not resent; neither are emails that already have an account.
export async function POST(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });

  const body = (await req.json().catch(() => null)) as { ids?: unknown } | null;
  const ids = Array.isArray(body?.ids)
    ? [...new Set(body.ids.filter((x): x is string => typeof x === "string" && x.startsWith("inv_")))]
    : [];
  if (ids.length === 0) return NextResponse.json({ error: "No invitations selected." }, { status: 400 });
  if (ids.length > MAX_IDS) return NextResponse.json({ error: `Resend at most ${MAX_IDS} invitations at a time.` }, { status: 400 });

  let found;
  try {
    found = await getClerkInvitationsByIds(ids);
  } catch (e) {
    return NextResponse.json({ error: clerkErrorMessage(e, "Unable to load invitations.") }, { status: 500 });
  }
  const records = await getConvexClient()
    .query(api.adminUserImports.AdminListInvitationRecords, { token: session.token })
    .catch(() => []);
  const nameById = new Map(records.map((r) => [r.clerkInvitationId, r.fullName]));
  const client = await clerkClient();

  const succeeded: { id: string; newId: string }[] = [];
  const failed: { id: string; error: string }[] = [];
  for (const id of ids) {
    const inv = found.get(id);
    if (!inv) {
      failed.push({ id, error: "Invitation not found." });
      continue;
    }
    if (inv.status !== "pending" && inv.status !== "expired") {
      failed.push({ id, error: `This invitation is ${inv.status} and can't be resent.` });
      continue;
    }
    try {
      if (await findClerkUserByEmail(inv.emailAddress)) {
        failed.push({ id, error: `${inv.emailAddress} already has an account.` });
        continue;
      }
      if (inv.status === "pending") await client.invitations.revokeInvitation(inv.id);
      const fresh = await sendClerkInvitation({
        token: session.token,
        email: inv.emailAddress,
        fullName: nameById.get(inv.id) ?? null,
        invitedBy: session.username,
        origin: req.nextUrl.origin,
        resentFrom: inv.id,
      });
      succeeded.push({ id, newId: fresh.id });
    } catch (e) {
      failed.push({ id, error: clerkErrorMessage(e, "Unable to resend the invitation.") });
    }
  }

  return NextResponse.json({ ok: failed.length === 0, succeeded: succeeded.length, resent: succeeded, failed });
}
