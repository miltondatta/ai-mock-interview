import { NextRequest, NextResponse } from "next/server";
import { api } from "@/convex/_generated/api";
import { Id } from "@/convex/_generated/dataModel";
import { getAdminSession, getConvexClient } from "@/lib/adminAuth";
import { planErrorResponse } from "@/lib/adminPlans";

export const dynamic = "force-dynamic";

// POST /api/admin/languages/status { id, active } - activate/deactivate a
// language (M10). Deactivation hides it from candidate pickers; nothing is deleted.
export async function POST(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body.id !== "string" || typeof body.active !== "boolean") {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  try {
    const result = await getConvexClient().mutation(api.adminSettings.AdminSetLanguageActive, {
      token: session.token,
      id: body.id as Id<"AdminLanguageTable">,
      active: body.active,
    });
    return NextResponse.json(result);
  } catch (e) {
    return planErrorResponse(e, "Couldn't update the language. Please try again.");
  }
}
