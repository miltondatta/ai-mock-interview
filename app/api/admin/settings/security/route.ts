import { NextRequest, NextResponse } from "next/server";
import { api } from "@/convex/_generated/api";
import { getAdminSession, getConvexClient } from "@/lib/adminAuth";
import { planErrorResponse } from "@/lib/adminPlans";

export const dynamic = "force-dynamic";

const num = (v: unknown) => (typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN);

// POST /api/admin/settings/security - Security Settings (M10, admin login only).
export async function POST(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: "Invalid request." }, { status: 400 });

  const maxSessions = body.maxSessions === null || body.maxSessions === "" || body.maxSessions === undefined ? null : num(body.maxSessions);
  try {
    const result = await getConvexClient().mutation(api.adminSettings.AdminSaveSecuritySettings, {
      token: session.token,
      passwordMinLength: num(body.passwordMinLength),
      requireUppercase: body.requireUppercase === true,
      requireNumber: body.requireNumber === true,
      requireSymbol: body.requireSymbol === true,
      sessionHours: num(body.sessionHours),
      maxSessions,
    });
    return NextResponse.json(result);
  } catch (e) {
    return planErrorResponse(e, "Couldn't save security settings. Please try again.");
  }
}
