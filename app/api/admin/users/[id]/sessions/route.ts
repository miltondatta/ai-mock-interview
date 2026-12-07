import { NextRequest, NextResponse } from "next/server";
import { clerkClient } from "@clerk/nextjs/server";
import { getAdminSession } from "@/lib/adminAuth";
import { clerkErrorMessage, isClerkUserId } from "@/lib/adminUsers";

export const dynamic = "force-dynamic";

// POST /api/admin/users/:id/sessions { sessionId? }
// Revokes one session (ownership-checked, like app/api/account/sessions/revoke)
// or, without a sessionId, every active session of the user. Uses the
// existing Clerk Backend API integration.
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });

  const { id } = await params;
  if (!isClerkUserId(id)) {
    return NextResponse.json({ error: "This user has no sign-in account." }, { status: 400 });
  }

  const body = (await req.json().catch(() => ({}))) as { sessionId?: unknown };
  const sessionId = typeof body?.sessionId === "string" ? body.sessionId : "";

  try {
    const client = await clerkClient();
    if (sessionId) {
      const s = await client.sessions.getSession(sessionId);
      if (s.userId !== id) {
        return NextResponse.json({ error: "That session doesn't belong to this user." }, { status: 403 });
      }
      await client.sessions.revokeSession(sessionId);
      return NextResponse.json({ ok: true, revoked: 1 });
    }

    const list = await client.sessions.getSessionList({ userId: id, status: "active", limit: 100 });
    for (const s of list.data) await client.sessions.revokeSession(s.id);
    return NextResponse.json({ ok: true, revoked: list.data.length });
  } catch (e) {
    return NextResponse.json({ error: clerkErrorMessage(e, "Unable to revoke sessions.") }, { status: 500 });
  }
}
