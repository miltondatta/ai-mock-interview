import { mutation, query, QueryCtx, MutationCtx } from "./_generated/server";
import { ConvexError, v } from "convex/values";
import { Doc, Id } from "./_generated/dataModel";
import { requirePermission } from "./adminRbac";

// Enterprise seat allocation (M5). Every function requires a live admin panel
// session. Seat counts are always derived (never stored):
//   capacity  = OrganizationTable.seatCapacity (undefined = not configured)
//   assigned  = members with seatAssignedAt
//   reserved  = Pending reservations whose email isn't already a seat holder
//   available = capacity - assigned - reserved
// Capacity is re-checked inside every mutation; Convex mutations are
// serializable transactions, so concurrent assignments can't over-allocate.
// Releasing a seat only changes the seat relationship - never the account.

const MAX_CAPACITY = 1_000_000;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

type SeatState = {
  org: Doc<"OrganizationTable">;
  members: Doc<"OrganizationMemberTable">[];
  reservations: Doc<"OrganizationSeatReservationTable">[]; // counted pending reservations
  capacity: number | null;
  assigned: number;
  reserved: number;
  available: number | null;
};

async function getOrgOrThrow(ctx: QueryCtx | MutationCtx, id: string) {
  const orgId = ctx.db.normalizeId("OrganizationTable", id);
  const org = orgId ? await ctx.db.get(orgId) : null;
  if (!org) throw new ConvexError({ code: "NOT_FOUND", message: "Organization not found." });
  return org;
}

async function emailsOf(ctx: QueryCtx | MutationCtx, members: Doc<"OrganizationMemberTable">[]) {
  const map = new Map<string, Doc<"OrganizationMemberTable">>();
  for (const m of members) {
    const u = await ctx.db.get(m.userId);
    if (u?.email) map.set(u.email.trim().toLowerCase(), m);
  }
  return map;
}

async function loadState(ctx: QueryCtx | MutationCtx, org: Doc<"OrganizationTable">): Promise<SeatState> {
  const [members, pending] = await Promise.all([
    ctx.db.query("OrganizationMemberTable").withIndex("by_org", (q) => q.eq("organizationId", org._id)).collect(),
    ctx.db
      .query("OrganizationSeatReservationTable")
      .withIndex("by_org_status", (q) => q.eq("organizationId", org._id).eq("status", "Pending"))
      .collect(),
  ]);
  const byEmail = await emailsOf(ctx, members);
  // A reservation for someone who already holds a seat here isn't counted twice.
  const reservations = pending.filter((r) => !byEmail.get(r.email)?.seatAssignedAt);
  const assigned = members.filter((m) => m.seatAssignedAt).length;
  const capacity = typeof org.seatCapacity === "number" ? org.seatCapacity : null;
  return {
    org,
    members,
    reservations,
    capacity,
    assigned,
    reserved: reservations.length,
    available: capacity === null ? null : capacity - assigned - reservations.length,
  };
}

function seatStatus(capacity: number | null, assigned: number, reserved: number) {
  if (capacity === null) return "Not configured";
  const available = capacity - assigned - reserved;
  if (available < 0) return "Over capacity";
  if (available === 0) return "Full";
  if (capacity > 0 && (assigned + reserved) / capacity >= 0.9) return "Near capacity";
  return "Available";
}

function summary(s: SeatState) {
  return {
    capacity: s.capacity,
    assigned: s.assigned,
    reserved: s.reserved,
    available: s.available,
    utilization: s.capacity ? Math.round((s.assigned / s.capacity) * 1000) / 10 : null,
    status: seatStatus(s.capacity, s.assigned, s.reserved),
  };
}

function assertWritable(org: Doc<"OrganizationTable">, forNewSeats: boolean) {
  if (org.status === "Archived") {
    throw new ConvexError({ code: "VALIDATION", message: "Archived organizations can't change seat allocations." });
  }
  if (forNewSeats && org.status === "Suspended") {
    throw new ConvexError({ code: "VALIDATION", message: "Suspended organizations can't receive new seats. Activate the organization first." });
  }
}

function assertCapacityFor(s: SeatState, needed: number) {
  if (s.capacity === null) {
    throw new ConvexError({
      code: "NOT_CONFIGURED",
      message: "Seat capacity isn't configured for this organization. Set the seat capacity before assigning seats.",
    });
  }
  const available = s.available ?? 0;
  if (needed > available) {
    throw new ConvexError({
      code: "CAPACITY",
      message:
        available <= 0
          ? "No seats are available. Release a seat or increase the seat capacity first."
          : `Only ${available} seat${available === 1 ? " is" : "s are"} available, but ${needed} ${needed === 1 ? "is" : "are"} needed.`,
    });
  }
}

async function personLabel(ctx: QueryCtx | MutationCtx, userId: Id<"UserTable">) {
  const u = await ctx.db.get(userId);
  return u ? u.name || u.email : "Unknown user";
}

async function log(
  ctx: MutationCtx,
  entry: Omit<Doc<"OrganizationSeatHistoryTable">, "_id" | "_creationTime" | "createdAt">
) {
  await ctx.db.insert("OrganizationSeatHistoryTable", { ...entry, createdAt: Date.now() });
}

// Converts a pending reservation into a seat for an existing member (the
// reserved slot becomes the assigned seat, so capacity is unchanged).
async function convertReservation(
  ctx: MutationCtx,
  r: Doc<"OrganizationSeatReservationTable">,
  member: Doc<"OrganizationMemberTable">,
  performedBy: string,
  note: string
) {
  const now = Date.now();
  if (!member.seatAssignedAt) {
    await ctx.db.patch(member._id, { seatAssignedAt: now, seatAssignedBy: performedBy, updatedAt: now });
  }
  await ctx.db.patch(r._id, { status: "Converted", resolution: note, resolvedAt: now, updatedAt: now });
  await log(ctx, {
    organizationId: r.organizationId,
    action: "Reservation converted",
    subject: await personLabel(ctx, member.userId),
    userId: member.userId,
    detail: note,
    performedBy,
  });
}

/* --------------------------------- Queries -------------------------------- */

// Organizations with their seat summary (selector + overview lists).
export const AdminListSeatOrganizations = query({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    await requirePermission(ctx, args.token, "seats.view");
    const orgs = (await ctx.db.query("OrganizationTable").collect()).sort((a, b) => a.name.localeCompare(b.name));
    return await Promise.all(
      orgs.map(async (o) => {
        const s = await loadState(ctx, o);
        // `status` is the organization status (the selector relies on it);
        // the seat summary's own status is returned as `seatStatus`.
        const { status: seatStatus, ...seats } = summary(s);
        return { _id: o._id, name: o.name, code: o.code, status: o.status, ...seats, seatStatus };
      })
    );
  },
});

export const AdminGetSeatOverview = query({
  args: { token: v.string(), organizationId: v.string() },
  handler: async (ctx, args) => {
    await requirePermission(ctx, args.token, "seats.view", args.organizationId);
    const orgId = ctx.db.normalizeId("OrganizationTable", args.organizationId);
    const org = orgId ? await ctx.db.get(orgId) : null;
    if (!org) return null;
    const s = await loadState(ctx, org);
    const [departments, teams, history] = await Promise.all([
      ctx.db.query("OrganizationDepartmentTable").withIndex("by_org", (q) => q.eq("organizationId", org._id)).collect(),
      ctx.db.query("OrganizationTeamTable").withIndex("by_org", (q) => q.eq("organizationId", org._id)).collect(),
      ctx.db
        .query("OrganizationSeatHistoryTable")
        .withIndex("by_org_createdAt", (q) => q.eq("organizationId", org._id))
        .order("desc")
        .take(200),
    ]);
    const deptName = new Map(departments.map((d) => [d._id as string, d.name]));
    const teamName = new Map(teams.map((t) => [t._id as string, t.name]));

    const members = await Promise.all(
      s.members.map(async (m) => {
        const u = await ctx.db.get(m.userId);
        return {
          memberId: m._id,
          userId: m.userId,
          name: u?.name ?? "",
          email: u?.email ?? "",
          departmentId: m.departmentId ?? null,
          departmentName: m.departmentId ? (deptName.get(m.departmentId) ?? null) : null,
          teamName: m.teamId ? (teamName.get(m.teamId) ?? null) : null,
          hasSeat: Boolean(m.seatAssignedAt),
          seatAssignedAt: m.seatAssignedAt ?? null,
          seatAssignedBy: m.seatAssignedBy ?? null,
        };
      })
    );
    members.sort((a, b) => (a.name || a.email).localeCompare(b.name || b.email));

    const bucket = new Map<string, number>();
    members.filter((m) => m.hasSeat).forEach((m) => {
      const k = m.departmentName ?? "No department";
      bucket.set(k, (bucket.get(k) ?? 0) + 1);
    });
    const departmentSeats = [...bucket.entries()]
      .map(([department, seats]) => ({ department, seats }))
      .sort((a, b) => b.seats - a.seats);

    return {
      organization: {
        _id: org._id,
        name: org.name,
        code: org.code,
        status: org.status,
        seatCapacityUpdatedAt: org.seatCapacityUpdatedAt ?? null,
        seatCapacityUpdatedBy: org.seatCapacityUpdatedBy ?? null,
      },
      summary: summary(s),
      members,
      reservations: s.reservations.map((r) => ({
        _id: r._id,
        email: r.email,
        fullName: r.fullName ?? null,
        clerkInvitationId: r.clerkInvitationId,
        departmentName: r.departmentId ? (deptName.get(r.departmentId) ?? null) : null,
        invitationAccepted: Boolean(r.invitationAccepted),
        createdBy: r.createdBy,
        createdAt: r.createdAt,
      })),
      departmentSeats,
      history: history.map((h) => ({
        _id: h._id,
        action: h.action,
        subject: h.subject ?? null,
        fromLabel: h.fromLabel ?? null,
        toLabel: h.toLabel ?? null,
        detail: h.detail ?? null,
        performedBy: h.performedBy,
        createdAt: h.createdAt,
      })),
    };
  },
});

/* -------------------------------- Capacity -------------------------------- */

export const AdminSetSeatCapacity = mutation({
  args: { token: v.string(), organizationId: v.string(), capacity: v.union(v.number(), v.null()), performedBy: v.string() },
  handler: async (ctx, args) => {
    await requirePermission(ctx, args.token, "seats.manage", args.organizationId);
    const org = await getOrgOrThrow(ctx, args.organizationId);
    assertWritable(org, false);
    const s = await loadState(ctx, org);
    if (args.capacity !== null) {
      if (!Number.isInteger(args.capacity) || args.capacity < 0 || args.capacity > MAX_CAPACITY) {
        throw new ConvexError({ code: "VALIDATION", message: `Seat capacity must be a whole number between 0 and ${MAX_CAPACITY.toLocaleString()}.` });
      }
      const committed = s.assigned + s.reserved;
      if (args.capacity < committed) {
        throw new ConvexError({
          code: "CAPACITY",
          message: `Capacity can't be lower than the ${committed} seats already assigned or reserved. Release seats first.`,
        });
      }
    } else if (s.assigned + s.reserved > 0) {
      throw new ConvexError({ code: "CAPACITY", message: "Release all assigned and reserved seats before clearing the capacity." });
    }
    const previous = s.capacity;
    if (previous === args.capacity) return { changed: false };
    const now = Date.now();
    await ctx.db.patch(org._id, {
      seatCapacity: args.capacity ?? undefined,
      seatCapacityUpdatedAt: now,
      seatCapacityUpdatedBy: args.performedBy,
    });
    await log(ctx, {
      organizationId: org._id,
      action: "Capacity changed",
      fromLabel: previous === null ? "Not configured" : String(previous),
      toLabel: args.capacity === null ? "Not configured" : String(args.capacity),
      performedBy: args.performedBy,
    });
    return { changed: true };
  },
});

/* ------------------------------ Seat actions ------------------------------ */

export const AdminAssignSeats = mutation({
  args: {
    token: v.string(),
    organizationId: v.string(),
    memberIds: v.array(v.id("OrganizationMemberTable")),
    performedBy: v.string(),
  },
  handler: async (ctx, args) => {
    await requirePermission(ctx, args.token, "seats.assign", args.organizationId);
    const org = await getOrgOrThrow(ctx, args.organizationId);
    assertWritable(org, true);
    const s = await loadState(ctx, org);
    const byId = new Map(s.members.map((m) => [m._id as string, m]));
    const ids = [...new Set(args.memberIds.map(String))].slice(0, 500);

    const toAssign: Doc<"OrganizationMemberTable">[] = [];
    const alreadySeated: string[] = [];
    for (const id of ids) {
      const m = byId.get(id);
      // Server-side isolation: members of another organization are rejected.
      if (!m) throw new ConvexError({ code: "VALIDATION", message: "A selected member doesn't belong to this organization." });
      if (m.seatAssignedAt) alreadySeated.push(await personLabel(ctx, m.userId));
      else toAssign.push(m);
    }
    if (toAssign.length === 0) return { assigned: 0, alreadySeated };

    // Members with their own pending reservation use that reserved slot.
    const reservationByEmail = new Map(s.reservations.map((r) => [r.email, r]));
    const ownReservation = new Map<string, Doc<"OrganizationSeatReservationTable">>();
    for (const m of toAssign) {
      const u = await ctx.db.get(m.userId);
      const r = u ? reservationByEmail.get(u.email.trim().toLowerCase()) : undefined;
      if (r) ownReservation.set(m._id, r);
    }
    assertCapacityFor(s, toAssign.length - ownReservation.size);

    const now = Date.now();
    for (const m of toAssign) {
      const r = ownReservation.get(m._id);
      if (r) {
        await convertReservation(ctx, r, m, args.performedBy, "Seat assigned to the invited member.");
        continue;
      }
      await ctx.db.patch(m._id, { seatAssignedAt: now, seatAssignedBy: args.performedBy, updatedAt: now });
      await log(ctx, {
        organizationId: org._id,
        action: "Assigned",
        subject: await personLabel(ctx, m.userId),
        userId: m.userId,
        performedBy: args.performedBy,
      });
    }
    return { assigned: toAssign.length, alreadySeated };
  },
});

// Moves a seat from one member to another in the same organization (capacity
// unchanged). Neither account is changed.
export const AdminReassignSeat = mutation({
  args: {
    token: v.string(),
    organizationId: v.string(),
    fromMemberId: v.id("OrganizationMemberTable"),
    toMemberId: v.id("OrganizationMemberTable"),
    performedBy: v.string(),
  },
  handler: async (ctx, args) => {
    await requirePermission(ctx, args.token, "seats.assign", args.organizationId);
    const org = await getOrgOrThrow(ctx, args.organizationId);
    assertWritable(org, true);
    if (args.fromMemberId === args.toMemberId) {
      throw new ConvexError({ code: "VALIDATION", message: "Choose two different members." });
    }
    const [from, to] = await Promise.all([ctx.db.get(args.fromMemberId), ctx.db.get(args.toMemberId)]);
    if (!from || !to || from.organizationId !== org._id || to.organizationId !== org._id) {
      throw new ConvexError({ code: "VALIDATION", message: "Both members must belong to this organization." });
    }
    if (!from.seatAssignedAt) throw new ConvexError({ code: "VALIDATION", message: "The member you're moving the seat from doesn't hold a seat." });
    if (to.seatAssignedAt) throw new ConvexError({ code: "VALIDATION", message: "The receiving member already holds a seat." });

    const now = Date.now();
    await ctx.db.patch(from._id, { seatAssignedAt: undefined, seatAssignedBy: undefined, updatedAt: now });
    await ctx.db.patch(to._id, { seatAssignedAt: now, seatAssignedBy: args.performedBy, updatedAt: now });

    // A pending reservation for the receiving member is no longer needed.
    const toUser = await ctx.db.get(to.userId);
    if (toUser) {
      const r = await ctx.db
        .query("OrganizationSeatReservationTable")
        .withIndex("by_email_status", (q) => q.eq("email", toUser.email.trim().toLowerCase()).eq("status", "Pending"))
        .first();
      if (r && r.organizationId === org._id) {
        await ctx.db.patch(r._id, { status: "Released", resolution: "Member received a reassigned seat.", resolvedAt: now, updatedAt: now });
      }
    }

    await log(ctx, {
      organizationId: org._id,
      action: "Reassigned",
      subject: await personLabel(ctx, to.userId),
      userId: to.userId,
      fromLabel: await personLabel(ctx, from.userId),
      toLabel: await personLabel(ctx, to.userId),
      performedBy: args.performedBy,
    });
    return { ok: true };
  },
});

export const AdminReleaseSeats = mutation({
  args: {
    token: v.string(),
    organizationId: v.string(),
    memberIds: v.array(v.id("OrganizationMemberTable")),
    performedBy: v.string(),
  },
  handler: async (ctx, args) => {
    await requirePermission(ctx, args.token, "seats.assign", args.organizationId);
    const org = await getOrgOrThrow(ctx, args.organizationId);
    assertWritable(org, false);
    const now = Date.now();
    let released = 0;
    for (const id of [...new Set(args.memberIds)].slice(0, 500)) {
      const m = await ctx.db.get(id);
      if (!m || m.organizationId !== org._id) {
        throw new ConvexError({ code: "VALIDATION", message: "A selected member doesn't belong to this organization." });
      }
      if (!m.seatAssignedAt) continue; // idempotent
      await ctx.db.patch(m._id, { seatAssignedAt: undefined, seatAssignedBy: undefined, updatedAt: now });
      await log(ctx, {
        organizationId: org._id,
        action: "Released",
        subject: await personLabel(ctx, m.userId),
        userId: m.userId,
        performedBy: args.performedBy,
      });
      released++;
    }
    return { released };
  },
});

/* ------------------------------ Reservations ------------------------------ */

async function reservationProblem(ctx: QueryCtx | MutationCtx, s: SeatState, email: string) {
  if (!EMAIL_RE.test(email)) return { code: "VALIDATION", message: "Enter a valid email address." };
  const existing = await ctx.db
    .query("OrganizationSeatReservationTable")
    .withIndex("by_email_status", (q) => q.eq("email", email).eq("status", "Pending"))
    .first();
  if (existing) {
    const other = existing.organizationId === s.org._id ? null : await ctx.db.get(existing.organizationId);
    return {
      code: "DUPLICATE",
      message: other
        ? `${email} already has a seat reserved in ${other.name}.`
        : `${email} already has a pending seat reservation in this organization.`,
    };
  }
  const users = await ctx.db.query("UserTable").collect();
  if (users.some((u) => u.email.trim().toLowerCase() === email)) {
    return {
      code: "HAS_ACCOUNT",
      message: `${email} already has a VivaLoops account. Add them from the organization's Members tab, then assign a seat.`,
    };
  }
  if (s.capacity === null) {
    return { code: "NOT_CONFIGURED", message: "Seat capacity isn't configured for this organization." };
  }
  if ((s.available ?? 0) < 1) {
    return { code: "CAPACITY", message: "No seats are available to reserve for an invitation." };
  }
  return null;
}

// Pre-check before an invitation is sent (re-validated on create).
export const AdminCheckSeatReservation = query({
  args: { token: v.string(), organizationId: v.string(), email: v.string() },
  handler: async (ctx, args) => {
    await requirePermission(ctx, args.token, "seats.assign", args.organizationId);
    const org = await getOrgOrThrow(ctx, args.organizationId);
    if (org.status === "Archived" || org.status === "Suspended") {
      return { code: "VALIDATION", message: `${org.status} organizations can't reserve seats.` };
    }
    return await reservationProblem(ctx, await loadState(ctx, org), args.email.trim().toLowerCase());
  },
});

export const AdminCreateSeatReservation = mutation({
  args: {
    token: v.string(),
    organizationId: v.string(),
    email: v.string(),
    fullName: v.optional(v.string()),
    clerkInvitationId: v.string(),
    departmentId: v.optional(v.id("OrganizationDepartmentTable")),
    teamId: v.optional(v.id("OrganizationTeamTable")),
    performedBy: v.string(),
  },
  handler: async (ctx, args) => {
    await requirePermission(ctx, args.token, "seats.assign", args.organizationId);
    const org = await getOrgOrThrow(ctx, args.organizationId);
    assertWritable(org, true);
    const email = args.email.trim().toLowerCase();
    const s = await loadState(ctx, org);
    const problem = await reservationProblem(ctx, s, email);
    if (problem) throw new ConvexError(problem);

    let departmentId = args.departmentId;
    let teamId = args.teamId;
    if (departmentId) {
      const d = await ctx.db.get(departmentId);
      if (!d || d.organizationId !== org._id) departmentId = undefined;
    }
    if (teamId) {
      const t = await ctx.db.get(teamId);
      if (!t || t.organizationId !== org._id || (departmentId && t.departmentId !== departmentId)) teamId = undefined;
      else departmentId = departmentId ?? t.departmentId;
    }

    const now = Date.now();
    const id = await ctx.db.insert("OrganizationSeatReservationTable", {
      organizationId: org._id,
      email,
      fullName: args.fullName?.trim() || undefined,
      clerkInvitationId: args.clerkInvitationId,
      departmentId,
      teamId,
      status: "Pending",
      createdBy: args.performedBy,
      createdAt: now,
      updatedAt: now,
    });
    await log(ctx, {
      organizationId: org._id,
      action: "Reserved",
      subject: args.fullName?.trim() || email,
      detail: `Seat reserved for invitation to ${email}`,
      performedBy: args.performedBy,
    });
    return id;
  },
});

// Releases a reservation only; the invitation itself is managed in
// Invitation Management (M3) and is not revoked here.
export const AdminReleaseSeatReservation = mutation({
  args: {
    token: v.string(),
    organizationId: v.string(),
    reservationId: v.id("OrganizationSeatReservationTable"),
    performedBy: v.string(),
  },
  handler: async (ctx, args) => {
    await requirePermission(ctx, args.token, "seats.assign", args.organizationId);
    const org = await getOrgOrThrow(ctx, args.organizationId);
    const r = await ctx.db.get(args.reservationId);
    if (!r || r.organizationId !== org._id) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Reservation not found in this organization." });
    }
    if (r.status !== "Pending") return { released: false };
    const now = Date.now();
    await ctx.db.patch(r._id, { status: "Released", resolution: "Released by an administrator.", resolvedAt: now, updatedAt: now });
    await log(ctx, {
      organizationId: org._id,
      action: "Reservation released",
      subject: r.fullName || r.email,
      performedBy: args.performedBy,
    });
    return { released: true };
  },
});

// Pending reservations to reconcile, with the current invitation id after
// following M3 resend chains (supersededBy).
export const AdminListPendingSeatReservations = query({
  args: { token: v.string(), organizationId: v.optional(v.string()) },
  handler: async (ctx, args) => {
    await requirePermission(ctx, args.token, "seats.view", args.organizationId ?? null);
    const orgId = args.organizationId ? ctx.db.normalizeId("OrganizationTable", args.organizationId) : null;
    if (args.organizationId && !orgId) return [];
    const rows = orgId
      ? await ctx.db
          .query("OrganizationSeatReservationTable")
          .withIndex("by_org_status", (q) => q.eq("organizationId", orgId).eq("status", "Pending"))
          .collect()
      : await ctx.db.query("OrganizationSeatReservationTable").withIndex("by_status", (q) => q.eq("status", "Pending")).collect();
    return await Promise.all(
      rows.map(async (r) => {
        let current = r.clerkInvitationId;
        for (let i = 0; i < 20; i++) {
          const rec = await ctx.db
            .query("AdminInvitationTable")
            .withIndex("by_clerk_id", (q) => q.eq("clerkInvitationId", current))
            .first();
          if (!rec?.supersededBy) break;
          current = rec.supersededBy;
        }
        return { _id: r._id, email: r.email, clerkInvitationId: r.clerkInvitationId, currentInvitationId: current };
      })
    );
  },
});

// Applies live Clerk invitation state to pending reservations:
//  - email is now a member of this org      -> converted (seat assigned) or released if already seated
//  - email joined another organization      -> released
//  - invitation accepted + account exists   -> member created with the reserved seat
//  - invitation accepted, no account record -> stays reserved (awaiting first sign-in)
//  - invitation revoked / expired / missing -> released
export const AdminReconcileSeatReservations = mutation({
  args: {
    token: v.string(),
    updates: v.array(
      v.object({
        reservationId: v.id("OrganizationSeatReservationTable"),
        invitationId: v.string(),
        clerkStatus: v.union(v.string(), v.null()), // null = not found in Clerk
        expiresAt: v.union(v.number(), v.null()),
      })
    ),
  },
  handler: async (ctx, args) => {
    await requirePermission(ctx, args.token, "seats.assign");
    const actor = "System (invitation reconciliation)";
    const now = Date.now();
    let users: Doc<"UserTable">[] | null = null;
    let changed = 0;
    for (const u of args.updates.slice(0, 1000)) {
      const found = await ctx.db.get(u.reservationId);
      if (!found || found.status !== "Pending") continue;
      const r: Doc<"OrganizationSeatReservationTable"> = found;
      if (u.invitationId !== r.clerkInvitationId) {
        await ctx.db.patch(r._id, { clerkInvitationId: u.invitationId, updatedAt: now });
      }
      const release = async (resolution: string) => {
        await ctx.db.patch(r._id, { status: "Released", resolution, resolvedAt: now, updatedAt: now });
        await log(ctx, { organizationId: r.organizationId, action: "Reservation released", subject: r.fullName || r.email, detail: resolution, performedBy: actor });
        changed++;
      };

      users = users ?? (await ctx.db.query("UserTable").collect());
      const user = users.find((x) => x.email.trim().toLowerCase() === r.email);
      const membership = user
        ? await ctx.db.query("OrganizationMemberTable").withIndex("by_user", (q) => q.eq("userId", user._id)).first()
        : null;

      if (membership && membership.organizationId === r.organizationId) {
        if (membership.seatAssignedAt) await release("Member already holds a seat.");
        else {
          await convertReservation(ctx, r, membership, actor, "Invited member joined the organization.");
          changed++;
        }
        continue;
      }
      if (membership) {
        await release("Invitee belongs to another organization.");
        continue;
      }
      const expired = u.clerkStatus === "expired" || (u.clerkStatus === "pending" && u.expiresAt !== null && u.expiresAt < now);
      if (u.clerkStatus === null) await release("Invitation no longer exists.");
      else if (u.clerkStatus === "revoked") await release("Invitation was revoked.");
      else if (expired) await release("Invitation expired.");
      else if (u.clerkStatus === "accepted") {
        if (user) {
          const org = await ctx.db.get(r.organizationId);
          if (!org || org.status === "Archived") {
            await release("Organization is archived.");
            continue;
          }
          let departmentId = r.departmentId;
          let teamId = r.teamId;
          if (departmentId && !(await ctx.db.get(departmentId))) departmentId = undefined;
          if (teamId && !(await ctx.db.get(teamId))) teamId = undefined;
          const memberId = await ctx.db.insert("OrganizationMemberTable", {
            organizationId: r.organizationId,
            userId: user._id,
            departmentId,
            teamId,
            addedBy: `Seat invitation (${r.createdBy})`,
            createdAt: now,
            updatedAt: now,
          });
          const member = (await ctx.db.get(memberId))!;
          await convertReservation(ctx, r, member, actor, "Invitation accepted; member added with the reserved seat.");
          changed++;
        } else if (!r.invitationAccepted) {
          await ctx.db.patch(r._id, { invitationAccepted: true, updatedAt: now });
        }
      }
    }
    return { changed };
  },
});
