import { NextRequest, NextResponse } from "next/server";
import { api } from "@/convex/_generated/api";
import { Id } from "@/convex/_generated/dataModel";
import { getAdminSession, getConvexClient } from "@/lib/adminAuth";
import { planErrorResponse } from "@/lib/adminPlans";

export const dynamic = "force-dynamic";

const str = (v: unknown) => (typeof v === "string" ? v : "");

// PATCH /api/admin/profile - My Profile (M10). Acts only on the signed-in
// administrator account (resolved from the session in Convex).
// imageStorageId: omitted = keep, null = remove, string = newly uploaded file.
export async function PATCH(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: "Invalid request." }, { status: 400 });

  let imageStorageId: Id<"_storage"> | null | undefined;
  if (body.imageStorageId === null) imageStorageId = null;
  else if (typeof body.imageStorageId === "string" && body.imageStorageId) imageStorageId = body.imageStorageId as Id<"_storage">;

  try {
    const result = await getConvexClient().mutation(api.adminSettings.AdminUpdateMyProfile, {
      token: session.token,
      displayName: str(body.displayName),
      contactEmail: str(body.contactEmail),
      ...(imageStorageId !== undefined ? { imageStorageId } : {}),
    });
    return NextResponse.json(result);
  } catch (e) {
    return planErrorResponse(e, "Couldn't update your profile. Please try again.");
  }
}
