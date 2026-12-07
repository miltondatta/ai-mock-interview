import { mutation, query } from "./_generated/server";
import { v } from "convex/values";
import { requireSession } from "./admin";

// Admin bulk user import + invitation records (M3).
//
// Identity provisioning itself happens in the Next.js admin API routes through
// Clerk (the only authentication system). These functions only keep the job /
// per-record state needed to process an import in bounded batches, resume it
// after an interruption, report results, and remember who sent an invitation.
// Every function requires a live admin panel session.

const STALE_CLAIM_MS = 5 * 60 * 1000;
const MAX_ROWS_PER_CALL = 500;

const rowInput = v.object({
  rowNumber: v.number(),
  email: v.string(),
  fullName: v.string(),
  phone: v.optional(v.string()),
  status: v.string(), // "pending" | "invalid" | "duplicate" | "skipped"
  reason: v.optional(v.string()),
});

function remaining(job: {
  totalRecords: number;
  invalidRecords: number;
  duplicateRecords: number;
  existingRecords: number;
  succeeded: number;
  failed: number;
}) {
  return Math.max(
    0,
    job.totalRecords - job.invalidRecords - job.duplicateRecords - job.existingRecords - job.succeeded - job.failed
  );
}

/* --------------------------------- Imports -------------------------------- */

// Most recent earlier import of the same file contents (repeat-import guard).
export const AdminFindImportByHash = query({
  args: { token: v.string(), fileHash: v.string() },
  handler: async (ctx, args) => {
    await requireSession(ctx, args.token);
    const rows = await ctx.db
      .query("AdminUserImportTable")
      .withIndex("by_hash", (q) => q.eq("fileHash", args.fileHash))
      .collect();
    const live = rows.filter((r) => r.status !== "cancelled" && r.status !== "preparing").sort((a, b) => b.createdAt - a.createdAt);
    const last = live[0];
    return last
      ? { _id: last._id, fileName: last.fileName, createdAt: last.createdAt, status: last.status, createdBy: last.createdBy }
      : null;
  },
});

export const AdminCreateImport = mutation({
  args: {
    token: v.string(),
    fileName: v.string(),
    fileHash: v.string(),
    mode: v.string(),
    createdBy: v.string(),
    totalRecords: v.number(),
    invalidRecords: v.number(),
    duplicateRecords: v.number(),
    existingRecords: v.number(),
  },
  handler: async (ctx, args) => {
    await requireSession(ctx, args.token);
    if (args.mode !== "invite" && args.mode !== "create") throw new Error("Invalid import mode.");
    const now = Date.now();
    return await ctx.db.insert("AdminUserImportTable", {
      fileName: args.fileName.slice(0, 200),
      fileHash: args.fileHash,
      mode: args.mode,
      // "preparing" until every row is stored; processing refuses to start before that.
      status: "preparing",
      createdBy: args.createdBy,
      totalRecords: args.totalRecords,
      invalidRecords: args.invalidRecords,
      duplicateRecords: args.duplicateRecords,
      existingRecords: args.existingRecords,
      succeeded: 0,
      invitationsSent: 0,
      accountsCreated: 0,
      failed: 0,
      createdAt: now,
      updatedAt: now,
    });
  },
});

export const AdminAddImportRows = mutation({
  args: { token: v.string(), importId: v.id("AdminUserImportTable"), rows: v.array(rowInput) },
  handler: async (ctx, args) => {
    await requireSession(ctx, args.token);
    if (args.rows.length > MAX_ROWS_PER_CALL) throw new Error("Too many rows in one call.");
    const job = await ctx.db.get(args.importId);
    if (!job || job.status !== "preparing") throw new Error("Import is not accepting rows.");
    const now = Date.now();
    for (const r of args.rows) {
      await ctx.db.insert("AdminUserImportRowTable", {
        importId: args.importId,
        rowNumber: r.rowNumber,
        email: r.email.slice(0, 320),
        fullName: r.fullName.slice(0, 200),
        phone: r.phone ? r.phone.slice(0, 40) : undefined,
        status: r.status,
        reason: r.reason,
        updatedAt: now,
      });
    }
    return args.rows.length;
  },
});

// Marks a fully stored import ready for processing.
export const AdminStartImport = mutation({
  args: { token: v.string(), importId: v.id("AdminUserImportTable") },
  handler: async (ctx, args) => {
    await requireSession(ctx, args.token);
    const job = await ctx.db.get(args.importId);
    if (!job) throw new Error("Import not found.");
    if (job.status !== "preparing") return job.status;
    const done = remaining(job) === 0;
    await ctx.db.patch(args.importId, {
      status: done ? "completed" : "processing",
      updatedAt: Date.now(),
      ...(done ? { completedAt: Date.now() } : {}),
    });
    return done ? "completed" : "processing";
  },
});

// Claims the next batch of records to provision. Records claimed by a request
// that never finished (older than STALE_CLAIM_MS) are claimed again; the API
// route re-checks Clerk before acting, so a retried record never creates a
// second identity or a second invitation.
export const AdminClaimImportRows = mutation({
  args: { token: v.string(), importId: v.id("AdminUserImportTable"), limit: v.number() },
  handler: async (ctx, args) => {
    await requireSession(ctx, args.token);
    const job = await ctx.db.get(args.importId);
    if (!job) throw new Error("Import not found.");
    if (job.status !== "processing") return { status: job.status, rows: [] };

    const now = Date.now();
    const limit = Math.max(1, Math.min(args.limit, 25));
    const stale = (
      await ctx.db
        .query("AdminUserImportRowTable")
        .withIndex("by_import_status", (q) => q.eq("importId", args.importId).eq("status", "processing"))
        .take(limit * 4)
    ).filter((r) => (r.claimedAt ?? 0) < now - STALE_CLAIM_MS);
    const pending = await ctx.db
      .query("AdminUserImportRowTable")
      .withIndex("by_import_status", (q) => q.eq("importId", args.importId).eq("status", "pending"))
      .take(limit);

    const claim = [...stale, ...pending].slice(0, limit);
    for (const r of claim) {
      await ctx.db.patch(r._id, { status: "processing", claimedAt: now, updatedAt: now });
    }

    if (claim.length === 0 && remaining(job) === 0) {
      await ctx.db.patch(args.importId, { status: "completed", completedAt: now, updatedAt: now });
      return { status: "completed", rows: [] };
    }
    return {
      status: "processing",
      rows: claim.map((r) => ({
        _id: r._id,
        rowNumber: r.rowNumber,
        email: r.email,
        fullName: r.fullName,
        phone: r.phone ?? null,
      })),
    };
  },
});

// Records the outcome of one claimed record and updates the job counters.
// Ignored unless the record is still "processing" so a record can't be
// counted twice.
export const AdminFinishImportRow = mutation({
  args: {
    token: v.string(),
    rowId: v.id("AdminUserImportRowTable"),
    // "succeeded" | "skipped" (existing account / pending invitation) | "failed" | "pending" (release, e.g. rate limited)
    status: v.string(),
    outcome: v.optional(v.string()), // "invited" | "created" when succeeded
    reason: v.optional(v.string()),
    clerkUserId: v.optional(v.string()),
    clerkInvitationId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireSession(ctx, args.token);
    const row = await ctx.db.get(args.rowId);
    if (!row || row.status !== "processing") return false;
    const job = await ctx.db.get(row.importId);
    if (!job) return false;
    const now = Date.now();

    if (args.status === "pending") {
      await ctx.db.patch(row._id, { status: "pending", claimedAt: undefined, updatedAt: now });
      return true;
    }
    if (!["succeeded", "skipped", "failed"].includes(args.status)) throw new Error("Invalid status.");

    await ctx.db.patch(row._id, {
      status: args.status,
      reason: args.reason,
      clerkUserId: args.clerkUserId,
      clerkInvitationId: args.clerkInvitationId,
      updatedAt: now,
    });

    const next = {
      succeeded: job.succeeded + (args.status === "succeeded" ? 1 : 0),
      invitationsSent: job.invitationsSent + (args.status === "succeeded" && args.outcome === "invited" ? 1 : 0),
      accountsCreated: job.accountsCreated + (args.status === "succeeded" && args.outcome === "created" ? 1 : 0),
      existingRecords: job.existingRecords + (args.status === "skipped" ? 1 : 0),
      failed: job.failed + (args.status === "failed" ? 1 : 0),
    };
    const done = remaining({ ...job, ...next }) === 0;
    await ctx.db.patch(job._id, {
      ...next,
      updatedAt: now,
      ...(done ? { status: "completed", completedAt: now } : {}),
    });
    return true;
  },
});

export const AdminGetImport = query({
  args: { token: v.string(), importId: v.id("AdminUserImportTable") },
  handler: async (ctx, args) => {
    await requireSession(ctx, args.token);
    const job = await ctx.db.get(args.importId);
    if (!job) return null;
    return { ...job, remaining: remaining(job) };
  },
});

export const AdminListImports = query({
  args: { token: v.string(), limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    await requireSession(ctx, args.token);
    const rows = await ctx.db
      .query("AdminUserImportTable")
      .withIndex("by_createdAt")
      .order("desc")
      .take(Math.min(args.limit ?? 10, 50));
    return rows.map((r) => ({ ...r, remaining: remaining(r) }));
  },
});

// Every record of an import, in file order (for the error report / summary).
export const AdminListImportRows = query({
  args: { token: v.string(), importId: v.id("AdminUserImportTable") },
  handler: async (ctx, args) => {
    await requireSession(ctx, args.token);
    const rows = await ctx.db
      .query("AdminUserImportRowTable")
      .withIndex("by_import_row", (q) => q.eq("importId", args.importId))
      .collect();
    return rows.map((r) => ({
      rowNumber: r.rowNumber,
      email: r.email,
      fullName: r.fullName,
      status: r.status,
      reason: r.reason ?? null,
      clerkUserId: r.clerkUserId ?? null,
      clerkInvitationId: r.clerkInvitationId ?? null,
    }));
  },
});

/* ------------------------------- Invitations ------------------------------ */

export const AdminRecordInvitation = mutation({
  args: {
    token: v.string(),
    clerkInvitationId: v.string(),
    email: v.string(),
    fullName: v.optional(v.string()),
    invitedBy: v.string(),
    importId: v.optional(v.id("AdminUserImportTable")),
    expiresAt: v.number(),
    resentFrom: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireSession(ctx, args.token);
    const existing = await ctx.db
      .query("AdminInvitationTable")
      .withIndex("by_clerk_id", (q) => q.eq("clerkInvitationId", args.clerkInvitationId))
      .first();
    if (existing) return existing._id;
    const id = await ctx.db.insert("AdminInvitationTable", {
      clerkInvitationId: args.clerkInvitationId,
      email: args.email.toLowerCase(),
      fullName: args.fullName || undefined,
      invitedBy: args.invitedBy,
      importId: args.importId,
      expiresAt: args.expiresAt,
      createdAt: Date.now(),
      resentFrom: args.resentFrom,
    });
    if (args.resentFrom) {
      const prev = await ctx.db
        .query("AdminInvitationTable")
        .withIndex("by_clerk_id", (q) => q.eq("clerkInvitationId", args.resentFrom!))
        .first();
      if (prev) await ctx.db.patch(prev._id, { supersededBy: args.clerkInvitationId });
    }
    return id;
  },
});

export const AdminListInvitationRecords = query({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    await requireSession(ctx, args.token);
    const rows = await ctx.db.query("AdminInvitationTable").collect();
    return rows.map((r) => ({
      clerkInvitationId: r.clerkInvitationId,
      email: r.email,
      fullName: r.fullName ?? null,
      invitedBy: r.invitedBy,
      importId: r.importId ?? null,
      expiresAt: r.expiresAt,
      createdAt: r.createdAt,
      resentFrom: r.resentFrom ?? null,
      supersededBy: r.supersededBy ?? null,
    }));
  },
});
