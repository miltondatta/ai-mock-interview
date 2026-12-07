import { NextRequest, NextResponse } from "next/server";
import { clerkClient } from "@clerk/nextjs/server";
import { getAdminSession } from "@/lib/adminAuth";
import { getClerkInvitationsByIds } from "@/lib/adminInvitations";
import { clerkErrorMessage } from "@/lib/adminUsers";

export const dynamic = "force-dynamic";

const MAX_IDS = 100;

// POST /api/admin/invitations/revoke { ids: string[] } - revokes pending
// Clerk invitations (the email link stops working).
export async function POST(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });

  const body = (await req.json().catch(() => null)) as { ids?: unknown } | null;
  const ids = Array.isArray(body?.ids)
    ? [...new Set(body.ids.filter((x): x is string => typeof x === "string" && x.startsWith("inv_")))]
    : [];
  if (ids.length === 0) return NextResponse.json({ error: "No invitations selected." }, { status: 400 });
  if (ids.length > MAX_IDS) return NextResponse.json({ error: `Revoke at most ${MAX_IDS} invitations at a time.` }, { status: 400 });

  let found;
  try {
    found = await getClerkInvitationsByIds(ids);
  } catch (e) {
    return NextResponse.json({ error: clerkErrorMessage(e, "Unable to load invitations.") }, { status: 500 });
  }
  const client = await clerkClient();
  let succeeded = 0;
  const failed: { id: string; error: string }[] = [];
  for (const id of ids) {
    const inv = found.get(id);
    if (!inv) {
      failed.push({ id, error: "Invitation not found." });
      continue;
    }
    if (inv.status !== "pending") {
      failed.push({ id, error: `Only pending invitations can be revoked (this one is ${inv.status}).` });
      continue;
    }
    try {
      await client.invitations.revokeInvitation(id);
      succeeded++;
    } catch (e) {
      failed.push({ id, error: clerkErrorMessage(e, "Unable to revoke the invitation.") });
    }
  }
  return NextResponse.json({ ok: failed.length === 0, succeeded, failed });
}
