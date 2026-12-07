import { NextRequest, NextResponse } from "next/server";
import { getAdminSession } from "@/lib/adminAuth";
import { getPlansForUsers, isClerkUserId } from "@/lib/adminUsers";

export const dynamic = "force-dynamic";

// POST /api/admin/users/plans { clerkIds } - current Clerk Billing plan name
// per user. Loaded separately from the directory because it is one Clerk API
// call per user (cached for a few minutes server-side).
export async function POST(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });

  const body = (await req.json().catch(() => null)) as { clerkIds?: unknown } | null;
  const ids = Array.isArray(body?.clerkIds)
    ? body.clerkIds.filter((x): x is string => typeof x === "string" && isClerkUserId(x)).slice(0, 2000)
    : [];

  const plans = await getPlansForUsers(ids);
  return NextResponse.json({ plans });
}
