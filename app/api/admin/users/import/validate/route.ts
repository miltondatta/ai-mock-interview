import { NextRequest, NextResponse } from "next/server";
import { getAdminSession } from "@/lib/adminAuth";
import { IMPORT_MAX_ROWS } from "@/lib/adminImport";
import { buildExistingLookup } from "@/lib/adminImportServer";

export const dynamic = "force-dynamic";

// POST /api/admin/users/import/validate { emails: string[] }
// Which of the given emails already have a VivaLoops account (Clerk identity or
// Convex user record) or a pending Clerk invitation. Only matches are returned.
export async function POST(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });

  const body = (await req.json().catch(() => null)) as { emails?: unknown } | null;
  const emails = Array.isArray(body?.emails)
    ? body.emails.filter((e): e is string => typeof e === "string").map((e) => e.trim().toLowerCase())
    : [];
  if (emails.length > IMPORT_MAX_ROWS) {
    return NextResponse.json({ error: `A file can contain at most ${IMPORT_MAX_ROWS.toLocaleString()} records.` }, { status: 400 });
  }

  try {
    const lookup = await buildExistingLookup(session.token);
    const wanted = new Set(emails);
    const users: Record<string, { id: string; name: string | null }> = {};
    const pendingInvitations: Record<string, string> = {};
    wanted.forEach((e) => {
      if (lookup.users[e]) users[e] = lookup.users[e];
      if (lookup.pendingInvitations[e]) pendingInvitations[e] = lookup.pendingInvitations[e];
    });
    return NextResponse.json({ users, pendingInvitations });
  } catch (e) {
    console.error("Import validation failed:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "Unable to check existing accounts. Please try again." }, { status: 500 });
  }
}
