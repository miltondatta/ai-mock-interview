import { NextRequest, NextResponse } from "next/server";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { getAdminSession, getConvexClient } from "@/lib/adminAuth";
import { organizationErrorResponse } from "@/lib/adminOrganizations";
import { reconcileSeatReservations, reserveSeatForInvitation, SeatReservationError } from "@/lib/adminSeats";

export const dynamic = "force-dynamic";

// GET /api/admin/organizations/:id/seats - seat overview (reservations are
// reconciled with live Clerk invitation status first).
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const { id } = await params;
  try {
    const reconciled = await reconcileSeatReservations(session.token, id);
    const overview = await getConvexClient().query(api.adminSeats.AdminGetSeatOverview, {
      token: session.token,
      organizationId: id,
    });
    if (!overview) return NextResponse.json({ error: "Organization not found." }, { status: 404 });
    return NextResponse.json({ ...overview, reconciled });
  } catch (e) {
    return organizationErrorResponse(e, "Unable to load seat allocation.");
  }
}

// POST /api/admin/organizations/:id/seats
//   { action: "setCapacity", capacity: number | null }
//   { action: "assign", memberIds }
//   { action: "reassign", fromMemberId, toMemberId }
//   { action: "release", memberIds }
//   { action: "reserve", email, fullName?, departmentId?, teamId? }
//   { action: "releaseReservation", reservationId }
// Every rule (capacity, organization ownership, duplicates) is enforced in Convex.
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const { id } = await params;
  const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const str = (k: string, max = 320) => (typeof b?.[k] === "string" ? (b[k] as string).slice(0, max) : "");
  const ids = (k: string) => (Array.isArray(b?.[k]) ? (b[k] as unknown[]).filter((x): x is string => typeof x === "string").slice(0, 500) : []);
  const token = session.token;
  const performedBy = session.username;
  const convex = getConvexClient();
  const m = api.adminSeats;
  try {
    switch (b?.action) {
      case "setCapacity": {
        const raw = b.capacity;
        const capacity = raw === null || raw === "" ? null : Number(raw);
        if (capacity !== null && !Number.isFinite(capacity)) {
          return NextResponse.json({ error: "Enter a valid seat capacity." }, { status: 400 });
        }
        const result = await convex.mutation(m.AdminSetSeatCapacity, { token, organizationId: id, capacity, performedBy });
        return NextResponse.json({ ok: true, ...result });
      }
      case "assign": {
        const memberIds = ids("memberIds") as Id<"OrganizationMemberTable">[];
        if (memberIds.length === 0) return NextResponse.json({ error: "Select at least one member." }, { status: 400 });
        const result = await convex.mutation(m.AdminAssignSeats, { token, organizationId: id, memberIds, performedBy });
        return NextResponse.json({ ok: true, ...result });
      }
      case "reassign": {
        const fromMemberId = str("fromMemberId", 100) as Id<"OrganizationMemberTable">;
        const toMemberId = str("toMemberId", 100) as Id<"OrganizationMemberTable">;
        if (!fromMemberId || !toMemberId) return NextResponse.json({ error: "Choose both members." }, { status: 400 });
        await convex.mutation(m.AdminReassignSeat, { token, organizationId: id, fromMemberId, toMemberId, performedBy });
        return NextResponse.json({ ok: true });
      }
      case "release": {
        const memberIds = ids("memberIds") as Id<"OrganizationMemberTable">[];
        if (memberIds.length === 0) return NextResponse.json({ error: "Select at least one member." }, { status: 400 });
        const result = await convex.mutation(m.AdminReleaseSeats, { token, organizationId: id, memberIds, performedBy });
        return NextResponse.json({ ok: true, ...result });
      }
      case "reserve": {
        const email = str("email").trim();
        if (!email) return NextResponse.json({ error: "Email is required." }, { status: 400 });
        const result = await reserveSeatForInvitation({
          token,
          organizationId: id,
          email,
          fullName: str("fullName", 150).trim() || undefined,
          departmentId: str("departmentId", 100) || undefined,
          teamId: str("teamId", 100) || undefined,
          performedBy,
          origin: req.nextUrl.origin,
        });
        return NextResponse.json({ ok: true, ...result });
      }
      case "releaseReservation": {
        const reservationId = str("reservationId", 100) as Id<"OrganizationSeatReservationTable">;
        if (!reservationId) return NextResponse.json({ error: "Reservation is required." }, { status: 400 });
        const result = await convex.mutation(m.AdminReleaseSeatReservation, { token, organizationId: id, reservationId, performedBy });
        return NextResponse.json({ ok: true, ...result });
      }
      default:
        return NextResponse.json({ error: "Unknown action." }, { status: 400 });
    }
  } catch (e) {
    if (e instanceof SeatReservationError) return NextResponse.json({ error: e.message }, { status: e.status });
    const clerkMessage = (e as { errors?: { longMessage?: string; message?: string }[] })?.errors?.[0];
    if (clerkMessage) {
      return NextResponse.json({ error: clerkMessage.longMessage || clerkMessage.message || "The invitation couldn't be sent." }, { status: 400 });
    }
    return organizationErrorResponse(e, "Unable to update seat allocation.");
  }
}
