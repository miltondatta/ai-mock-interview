import { NextRequest, NextResponse } from "next/server";
import { api } from "@/convex/_generated/api";
import { Id } from "@/convex/_generated/dataModel";
import { getAdminSession, getConvexClient } from "@/lib/adminAuth";
import { planErrorResponse } from "@/lib/adminPlans";

export const dynamic = "force-dynamic";

const str = (v: unknown) => (typeof v === "string" ? v : "");

async function readBody(req: NextRequest) {
  return (await req.json().catch(() => null)) as Record<string, unknown> | null;
}

// Interview Modes (M10). Validation, uniqueness, reference checks,
// authorisation (settings.update) and auditing happen in convex/adminSettings.ts.

// POST - create a mode. The identifier is derived from the name and never changes.
export async function POST(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const body = await readBody(req);
  if (!body) return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  try {
    const result = await getConvexClient().mutation(api.adminSettings.AdminCreateInterviewMode, {
      token: session.token,
      label: str(body.label),
      description: str(body.description),
      active: body.active !== false,
    });
    return NextResponse.json(result);
  } catch (e) {
    return planErrorResponse(e, "Couldn't create the interview mode. Please try again.");
  }
}

// PATCH - update name, description and/or active status.
export async function PATCH(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const body = await readBody(req);
  if (!body || typeof body.id !== "string") return NextResponse.json({ error: "Interview mode id is required." }, { status: 400 });
  try {
    const result = await getConvexClient().mutation(api.adminSettings.AdminUpdateInterviewMode, {
      token: session.token,
      id: body.id as Id<"InterviewModeTable">,
      label: str(body.label),
      description: str(body.description),
      active: body.active !== false,
    });
    return NextResponse.json(result);
  } catch (e) {
    return planErrorResponse(e, "Couldn't update the interview mode. Please try again.");
  }
}

// DELETE - custom, unreferenced modes only.
export async function DELETE(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const body = await readBody(req);
  if (!body || typeof body.id !== "string") return NextResponse.json({ error: "Interview mode id is required." }, { status: 400 });
  try {
    const result = await getConvexClient().mutation(api.adminSettings.AdminDeleteInterviewMode, {
      token: session.token,
      id: body.id as Id<"InterviewModeTable">,
    });
    return NextResponse.json(result);
  } catch (e) {
    return planErrorResponse(e, "Couldn't delete the interview mode. Please try again.");
  }
}
