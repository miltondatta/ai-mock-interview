import { NextRequest, NextResponse } from "next/server";
import { api } from "@/convex/_generated/api";
import { Id } from "@/convex/_generated/dataModel";
import { getAdminSession, getConvexClient } from "@/lib/adminAuth";
import { planErrorResponse } from "@/lib/adminPlans";

export const dynamic = "force-dynamic";

// DELETE /api/admin/profile/sessions { sessionId } - sign out another
// administrator session (M10). The current session uses Log out.
export async function DELETE(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body.sessionId !== "string") return NextResponse.json({ error: "Session id is required." }, { status: 400 });
  try {
    const result = await getConvexClient().mutation(api.adminSettings.AdminRevokeSession, {
      token: session.token,
      sessionId: body.sessionId as Id<"AdminSessionTable">,
    });
    return NextResponse.json(result);
  } catch (e) {
    return planErrorResponse(e, "Couldn't sign out that session. Please try again.");
  }
}
