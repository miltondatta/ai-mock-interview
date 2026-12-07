import { NextRequest, NextResponse } from "next/server";
import { api } from "@/convex/_generated/api";
import { getAdminSession, getConvexClient } from "@/lib/adminAuth";
import { clerkFullName, findClerkUserByEmail } from "@/lib/adminUsers";

export const dynamic = "force-dynamic";

// GET /api/admin/users/check-email?email= - duplicate email check used by the
// Create User form (Clerk identities and Convex user records).
export async function GET(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });

  const email = (req.nextUrl.searchParams.get("email") ?? "").trim();
  if (!email) return NextResponse.json({ exists: false });

  const [clerk, convex] = await Promise.all([
    findClerkUserByEmail(email).catch(() => null),
    getConvexClient().query(api.admin.AdminFindUserByEmail, { token: session.token, email }),
  ]);

  if (!clerk && !convex) return NextResponse.json({ exists: false });
  return NextResponse.json({
    exists: true,
    id: clerk?.id ?? convex?._id ?? null,
    name: convex?.name || (clerk ? clerkFullName(clerk) : "") || null,
  });
}
