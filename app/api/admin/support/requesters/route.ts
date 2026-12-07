import { NextRequest, NextResponse } from "next/server";
import { api } from "@/convex/_generated/api";
import { getAdminSession, getConvexClient } from "@/lib/adminAuth";
import { planErrorResponse } from "@/lib/adminPlans";

export const dynamic = "force-dynamic";

// GET /api/admin/support/requesters?search= - registered users for "Log ticket".
export async function GET(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  try {
    const users = await getConvexClient().query(api.support.AdminSearchSupportRequesters, {
      token: session.token,
      search: req.nextUrl.searchParams.get("search")?.slice(0, 100) ?? "",
    });
    return NextResponse.json({ users });
  } catch (e) {
    return planErrorResponse(e, "Unable to search users.");
  }
}
