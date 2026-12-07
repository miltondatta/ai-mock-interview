import { clerkClient } from "@clerk/nextjs/server";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { getConvexClient } from "@/lib/adminAuth";
import { findClerkUserByEmail } from "@/lib/adminUsers";
import { findPendingInvitation, getClerkInvitationsByIds, sendClerkInvitation } from "@/lib/adminInvitations";

// Server-side seat allocation helpers (M5). Used only from admin-authenticated
// API routes. Seat reservations reuse the M3 invitation flow (Clerk invitations
// + AdminInvitationTable); no separate invitation system.

function clerkExpiresAt(raw: unknown): number | null {
  const r = raw as { expires_at?: number | null } | null;
  return typeof r?.expires_at === "number" ? r.expires_at : null;
}

// Brings pending reservations in line with live Clerk invitation status
// (accepted / revoked / expired / resent). Returns false if Clerk couldn't be
// reached, in which case the stored state is shown unchanged.
export async function reconcileSeatReservations(token: string, organizationId?: string) {
  const convex = getConvexClient();
  const pending = await convex.query(api.adminSeats.AdminListPendingSeatReservations, { token, organizationId });
  if (pending.length === 0) return true;
  let invitations: Awaited<ReturnType<typeof getClerkInvitationsByIds>>;
  try {
    invitations = await getClerkInvitationsByIds(pending.map((p) => p.currentInvitationId));
  } catch (e) {
    console.error("Seat reservation reconciliation (Clerk) failed:", e instanceof Error ? e.message : e);
    return false;
  }
  await convex.mutation(api.adminSeats.AdminReconcileSeatReservations, {
    token,
    updates: pending.map((p) => {
      const inv = invitations.get(p.currentInvitationId);
      return {
        reservationId: p._id,
        invitationId: p.currentInvitationId,
        clerkStatus: inv ? inv.status : null,
        expiresAt: inv ? clerkExpiresAt(inv.raw) : null,
      };
    }),
  });
  return true;
}

export class SeatReservationError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

// Reserves a seat for an invitee: validates (capacity, duplicates, existing
// account), reuses a pending invitation for the email or sends one through the
// M3 helper, then records the reservation (capacity re-checked atomically).
export async function reserveSeatForInvitation(opts: {
  token: string;
  organizationId: string;
  email: string;
  fullName?: string;
  departmentId?: string;
  teamId?: string;
  performedBy: string;
  origin: string;
}) {
  const convex = getConvexClient();
  const email = opts.email.trim().toLowerCase();
  const problem = await convex.query(api.adminSeats.AdminCheckSeatReservation, {
    token: opts.token,
    organizationId: opts.organizationId,
    email,
  });
  if (problem) throw new SeatReservationError(problem.message, problem.code === "DUPLICATE" ? 409 : 400);

  if (await findClerkUserByEmail(email)) {
    throw new SeatReservationError(
      `${email} already has a sign-in account. Add them from the organization's Members tab once they've signed in, then assign a seat.`
    );
  }

  let invitationId: string;
  let createdNew = false;
  const existing = await findPendingInvitation(email);
  if (existing) {
    invitationId = existing.id;
  } else {
    const inv = await sendClerkInvitation({
      token: opts.token,
      email,
      fullName: opts.fullName || null,
      invitedBy: opts.performedBy,
      origin: opts.origin,
    });
    invitationId = inv.id;
    createdNew = true;
  }

  try {
    await convex.mutation(api.adminSeats.AdminCreateSeatReservation, {
      token: opts.token,
      organizationId: opts.organizationId,
      email,
      fullName: opts.fullName || undefined,
      clerkInvitationId: invitationId,
      departmentId: (opts.departmentId || undefined) as Id<"OrganizationDepartmentTable"> | undefined,
      teamId: (opts.teamId || undefined) as Id<"OrganizationTeamTable"> | undefined,
      performedBy: opts.performedBy,
    });
  } catch (e) {
    // Don't leave an invitation we just sent without its reservation.
    if (createdNew) {
      try {
        const client = await clerkClient();
        await client.invitations.revokeInvitation(invitationId);
      } catch {
        // best effort
      }
    }
    throw e;
  }
  return { invitationId, reusedInvitation: !createdNew };
}
