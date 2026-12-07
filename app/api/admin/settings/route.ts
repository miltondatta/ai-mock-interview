import { NextRequest, NextResponse } from "next/server";
import { api } from "@/convex/_generated/api";
import { getAdminSession, getConvexClient } from "@/lib/adminAuth";
import { planErrorResponse } from "@/lib/adminPlans";

export const dynamic = "force-dynamic";

const str = (v: unknown) => (typeof v === "string" ? v : "");

// POST /api/admin/settings - General Settings (M10). Validated, authorised
// (settings.update) and audited in Convex; same AdminSettingsTable keys as before.
export async function POST(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: "Invalid request." }, { status: 400 });

  try {
    const result = await getConvexClient().mutation(api.adminSettings.AdminSaveGeneralSettings, {
      token: session.token,
      siteName: str(body.siteName),
      supportEmail: str(body.supportEmail),
      announcement: str(body.announcement),
      allowNewRegistrations: body.allowNewRegistrations === true,
      maintenanceMode: body.maintenanceMode === true,
    });
    return NextResponse.json(result);
  } catch (e) {
    return planErrorResponse(e, "Couldn't save general settings. Please try again.");
  }
}
