import { clerkClient } from "@clerk/nextjs/server";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { getConvexClient } from "@/lib/adminAuth";
import type { ExistingLookup } from "@/lib/adminImport";
import { findPendingInvitation, pendingInvitationsByEmail, sendClerkInvitation } from "@/lib/adminInvitations";
import { clerkErrorMessage, clerkFullName, findClerkUserByEmail, listAllClerkUsers, primaryEmail, splitName } from "@/lib/adminUsers";

// Server-side Bulk User Import processing (M3). Called only from
// admin-authenticated API routes.

export const IMPORT_BATCH_SIZE = 10;

// Existing accounts (Clerk identities + Convex user records) and pending Clerk
// invitations, keyed by lowercased email.
export async function buildExistingLookup(token: string): Promise<ExistingLookup> {
  const [clerkUsers, convexUsers, pending] = await Promise.all([
    listAllClerkUsers(),
    getConvexClient().query(api.admin.ListUsers, { token }),
    pendingInvitationsByEmail(),
  ]);
  const users: ExistingLookup["users"] = {};
  convexUsers.forEach((u) => {
    if (u.email) users[u.email.toLowerCase()] = { id: String(u._id), name: u.name || null };
  });
  clerkUsers.forEach((u) => {
    const email = primaryEmail(u).toLowerCase();
    // Every email address on a Clerk account counts, not just the primary one.
    const all = new Set([email, ...u.emailAddresses.map((e) => e.emailAddress.toLowerCase())]);
    all.forEach((e) => {
      if (e) users[e] = { id: u.id, name: clerkFullName(u) || null };
    });
  });
  return { users, pendingInvitations: pending };
}

function isRateLimited(e: unknown) {
  const status = (e as { status?: number })?.status;
  return status === 429;
}

type ClaimedRow = {
  _id: Id<"AdminUserImportRowTable">;
  rowNumber: number;
  email: string;
  fullName: string;
  phone: string | null;
};

type RowOutcome =
  | { status: "succeeded"; outcome: "invited" | "created"; clerkUserId?: string; clerkInvitationId?: string }
  | { status: "skipped" | "failed"; reason: string }
  | { status: "pending" }; // rate limited - release for a later batch

// Provisions one record. Before acting it re-checks Clerk, so a record that
// was claimed again after an interrupted request never creates a second
// identity or a second invitation.
async function provisionRow(opts: {
  token: string;
  importId: Id<"AdminUserImportTable">;
  mode: "invite" | "create";
  row: ClaimedRow;
  invitedBy: string;
  origin: string;
}): Promise<RowOutcome> {
  const { token, importId, mode, row } = opts;
  const tag = String(importId);
  try {
    const existingUser = await findClerkUserByEmail(row.email);
    if (existingUser) {
      const meta = existingUser.privateMetadata as { adminImportId?: string } | undefined;
      if (mode === "create" && meta?.adminImportId === tag) {
        // Created by this import in an earlier, interrupted attempt: finish it.
        await getConvexClient().mutation(api.admin.AdminSaveUserRecord, {
          token,
          email: row.email,
          name: row.fullName,
          imageUrl: existingUser.imageUrl,
          phone: row.phone || undefined,
        });
        return { status: "succeeded", outcome: "created", clerkUserId: existingUser.id };
      }
      return { status: "skipped", reason: "Existing VivaLoops account" };
    }

    const existingConvex = await getConvexClient().query(api.admin.AdminFindUserByEmail, { token, email: row.email });
    if (existingConvex) return { status: "skipped", reason: "Existing VivaLoops user record" };

    const pending = await findPendingInvitation(row.email);
    if (pending) {
      const meta = pending.publicMetadata as { adminImportId?: string } | null;
      if (mode === "invite" && meta?.adminImportId === tag) {
        return { status: "succeeded", outcome: "invited", clerkInvitationId: pending.id };
      }
      return { status: "skipped", reason: "A pending invitation already exists for this email" };
    }

    if (mode === "invite") {
      const invitation = await sendClerkInvitation({
        token,
        email: row.email,
        fullName: row.fullName,
        invitedBy: opts.invitedBy,
        origin: opts.origin,
        importId,
      });
      return { status: "succeeded", outcome: "invited", clerkInvitationId: invitation.id };
    }

    // mode === "create": one Clerk identity, no password (the user signs in
    // with their email through the app's existing sign-in options).
    const { firstName, lastName } = splitName(row.fullName);
    const client = await clerkClient();
    const user = await client.users.createUser({
      emailAddress: [row.email],
      firstName,
      lastName: lastName || undefined,
      skipPasswordRequirement: true,
      privateMetadata: { adminImportId: tag },
    });
    try {
      await getConvexClient().mutation(api.admin.AdminSaveUserRecord, {
        token,
        email: row.email,
        name: row.fullName,
        imageUrl: user.imageUrl,
        phone: row.phone || undefined,
      });
    } catch (e) {
      console.error("Import: Convex record failed:", e instanceof Error ? e.message : e);
      // The sign-in account exists; the app record is created on first sign-in.
    }
    return { status: "succeeded", outcome: "created", clerkUserId: user.id };
  } catch (e) {
    if (isRateLimited(e)) return { status: "pending" };
    return {
      status: "failed",
      reason: clerkErrorMessage(e, mode === "invite" ? "Unable to send the invitation." : "Unable to create the account."),
    };
  }
}

// Claims and processes one bounded batch. Returns the updated job.
export async function processImportBatch(opts: {
  token: string;
  importId: Id<"AdminUserImportTable">;
  invitedBy: string;
  origin: string;
}) {
  const convex = getConvexClient();
  const job = await convex.query(api.adminUserImports.AdminGetImport, { token: opts.token, importId: opts.importId });
  if (!job) return { job: null, rateLimited: false, claimed: 0 };

  const claim = await convex.mutation(api.adminUserImports.AdminClaimImportRows, {
    token: opts.token,
    importId: opts.importId,
    limit: IMPORT_BATCH_SIZE,
  });

  let rateLimited = false;
  for (const row of claim.rows) {
    // After a rate limit, release the rest of the batch untouched.
    const result: RowOutcome = rateLimited
      ? { status: "pending" }
      : await provisionRow({
          token: opts.token,
          importId: opts.importId,
          mode: job.mode === "create" ? "create" : "invite",
          row,
          invitedBy: opts.invitedBy,
          origin: opts.origin,
        });
    if (result.status === "pending") rateLimited = true;
    await convex.mutation(api.adminUserImports.AdminFinishImportRow, {
      token: opts.token,
      rowId: row._id,
      status: result.status,
      ...(result.status === "succeeded"
        ? { outcome: result.outcome, clerkUserId: result.clerkUserId, clerkInvitationId: result.clerkInvitationId }
        : {}),
      ...(result.status === "skipped" || result.status === "failed" ? { reason: result.reason } : {}),
    });
  }

  const updated = await convex.query(api.adminUserImports.AdminGetImport, { token: opts.token, importId: opts.importId });
  return { job: updated, rateLimited, claimed: claim.rows.length };
}

export function publicImportJob(job: {
  _id: string;
  fileName: string;
  mode: string;
  status: string;
  createdBy: string;
  totalRecords: number;
  invalidRecords: number;
  duplicateRecords: number;
  existingRecords: number;
  succeeded: number;
  invitationsSent: number;
  accountsCreated: number;
  failed: number;
  remaining: number;
  createdAt: number;
  completedAt?: number;
}) {
  return {
    id: job._id,
    fileName: job.fileName,
    mode: job.mode,
    status: job.status,
    createdBy: job.createdBy,
    totalRecords: job.totalRecords,
    invalidRecords: job.invalidRecords,
    duplicateRecords: job.duplicateRecords,
    existingRecords: job.existingRecords,
    succeeded: job.succeeded,
    invitationsSent: job.invitationsSent,
    accountsCreated: job.accountsCreated,
    failed: job.failed,
    remaining: job.remaining,
    createdAt: job.createdAt,
    completedAt: job.completedAt ?? null,
  };
}

export type PublicImportJob = ReturnType<typeof publicImportJob>;
