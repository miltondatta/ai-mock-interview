import { NextRequest, NextResponse } from "next/server";
import { clerkClient } from "@clerk/nextjs/server";
import { recordUserAudit } from "@/lib/adminAudit";
import { getAdminSession } from "@/lib/adminAuth";
import { clerkErrorMessage, isClerkUserId } from "@/lib/adminUsers";

export const dynamic = "force-dynamic";

// POST /api/admin/users/status { clerkIds, action: "suspend" | "activate" }
// Suspend/activate uses Clerk's ban/unban - the account status mechanism of
// the existing Clerk integration. A banned user is signed out everywhere and
// cannot sign in until unbanned. Works for one or many users.
export async function POST(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });

  const body = (await req.json().catch(() => null)) as { clerkIds?: unknown; action?: unknown } | null;
  const action = body?.action === "suspend" ? "suspend" : body?.action === "activate" ? "activate" : null;
  const ids = Array.isArray(body?.clerkIds)
    ? [...new Set(body.clerkIds.filter((x): x is string => typeof x === "string" && isClerkUserId(x)))].slice(0, 500)
    : [];

  if (!action) return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  if (ids.length === 0) {
    return NextResponse.json({ error: "No users with a sign-in account were selected." }, { status: 400 });
  }

  const client = await clerkClient();
  const failed: { id: string; error: string }[] = [];
  let succeeded = 0;
  for (const id of ids) {
    try {
      if (action === "suspend") await client.users.banUser(id);
      else await client.users.unbanUser(id);
      succeeded += 1;
    } catch (e) {
      failed.push({ id, error: clerkErrorMessage(e, "Request failed.") });
    }
  }

  await recordUserAudit(session.token, {
    action: action === "suspend" ? "Users suspended" : "Users activated",
    summary: `${action === "suspend" ? "Suspended" : "Activated"} ${succeeded} of ${ids.length} user account(s) in Clerk${failed.length ? `; ${failed.length} failed` : ""}.`,
    result: succeeded === 0 ? "Failure" : "Success",
    targetLabel: ids.length === 1 ? ids[0] : `${ids.length} users`,
    metadata: [
      { label: "Clerk user IDs", value: ids.slice(0, 20).join(", ") + (ids.length > 20 ? "…" : "") },
      ...(failed.length ? [{ label: "Failures", value: failed.slice(0, 5).map((f) => `${f.id}: ${f.error}`).join("; ") }] : []),
    ],
  });
  return NextResponse.json(
    { ok: failed.length === 0, succeeded, failed },
    { status: failed.length > 0 && succeeded === 0 ? 400 : 200 }
  );
}
