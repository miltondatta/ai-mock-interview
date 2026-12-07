import { clerkClient } from "@clerk/nextjs/server";
import type { Invitation } from "@clerk/nextjs/server";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { getConvexClient } from "@/lib/adminAuth";
import { INVITATION_EXPIRY_DAYS } from "@/lib/adminImport";
import { listAllClerkUsers, primaryEmail } from "@/lib/adminUsers";

// Server-side invitation helpers (M3).
//
// Invitations are Clerk application invitations: Clerk sends the email, owns
// the sign-up link and tracks the lifecycle (pending / accepted / expired /
// revoked). The app has no email service of its own and none is added. Convex
// (AdminInvitationTable) only adds what Clerk doesn't store: recipient name,
// inviting admin, source import and the resend chain. Invitation URLs carry a
// sign-up ticket, so they are never returned to the browser.

const DAY_MS = 24 * 60 * 60 * 1000;

export type AdminInvitationStatus = "Pending" | "Accepted" | "Expired" | "Revoked";

export type AdminInvitationRow = {
  id: string; // Clerk invitation id
  email: string;
  recipientName: string | null;
  organization: null; // no organization model yet (M4)
  role: string | null; // "Candidate" for invitations sent from the admin panel
  invitedAt: number;
  expiresAt: number | null;
  status: AdminInvitationStatus;
  invitedBy: string | null;
  source: "Admin panel" | "Bulk import" | "Clerk";
  resent: boolean;
  recipientUserId: string | null; // Clerk user id once an account exists for the email
};

const STATUS_LABEL: Record<string, AdminInvitationStatus> = {
  pending: "Pending",
  accepted: "Accepted",
  expired: "Expired",
  revoked: "Revoked",
};

function clerkExpiresAt(inv: Invitation): number | null {
  const raw = inv.raw as unknown as { expires_at?: number | null } | null;
  return typeof raw?.expires_at === "number" ? raw.expires_at : null;
}

export async function listAllClerkInvitations(status?: "pending" | "revoked") {
  const client = await clerkClient();
  const out: Invitation[] = [];
  const limit = 500;
  for (let offset = 0; offset < 50_000; offset += limit) {
    const page = await client.invitations.getInvitationList({ limit, offset, ...(status ? { status } : {}) });
    out.push(...page.data);
    if (page.data.length < limit) break;
  }
  return out;
}

// Pending Clerk invitations keyed by lowercased email.
export async function pendingInvitationsByEmail() {
  const map: Record<string, string> = {};
  (await listAllClerkInvitations("pending")).forEach((inv) => {
    map[inv.emailAddress.toLowerCase()] = inv.id;
  });
  return map;
}

export async function findPendingInvitation(email: string) {
  const client = await clerkClient();
  const res = await client.invitations.getInvitationList({ query: email.trim(), status: "pending", limit: 20 });
  return res.data.find((i) => i.emailAddress.toLowerCase() === email.trim().toLowerCase()) ?? null;
}

export function invitationRedirectUrl(origin: string) {
  return `${origin.replace(/\/$/, "")}/sign-up`;
}

// Creates a Clerk invitation (Clerk emails the recipient) and records the
// admin-side details in Convex. Callers must have already checked that no
// account exists for the email.
export async function sendClerkInvitation(opts: {
  token: string;
  email: string;
  fullName?: string | null;
  invitedBy: string;
  origin: string;
  importId?: Id<"AdminUserImportTable">;
  resentFrom?: string;
}) {
  const client = await clerkClient();
  const invitation = await client.invitations.createInvitation({
    emailAddress: opts.email.trim(),
    expiresInDays: INVITATION_EXPIRY_DAYS,
    notify: true,
    redirectUrl: invitationRedirectUrl(opts.origin),
    // Lets an interrupted import recognise its own invitation on retry.
    publicMetadata: opts.importId ? { adminImportId: String(opts.importId) } : undefined,
    // A resend replaces an invitation that was just revoked or has expired.
    ignoreExisting: Boolean(opts.resentFrom),
  });
  const expiresAt = clerkExpiresAt(invitation) ?? invitation.createdAt + INVITATION_EXPIRY_DAYS * DAY_MS;
  try {
    await getConvexClient().mutation(api.adminUserImports.AdminRecordInvitation, {
      token: opts.token,
      clerkInvitationId: invitation.id,
      email: opts.email.trim(),
      fullName: opts.fullName || undefined,
      invitedBy: opts.invitedBy,
      importId: opts.importId,
      expiresAt,
      resentFrom: opts.resentFrom,
    });
  } catch (e) {
    // The invitation itself was sent; only the inviter/name details are missing.
    console.error("Recording invitation details failed:", e instanceof Error ? e.message : e);
  }
  return invitation;
}

export async function getInvitationDirectory(token: string): Promise<AdminInvitationRow[]> {
  const convex = getConvexClient();
  const [active, revoked, records, users] = await Promise.all([
    listAllClerkInvitations(),
    listAllClerkInvitations("revoked"),
    convex.query(api.adminUserImports.AdminListInvitationRecords, { token }),
    listAllClerkUsers(),
  ]);

  const recordById = new Map(records.map((r) => [r.clerkInvitationId, r]));
  // Invitations replaced by a resend are hidden; the replacement is shown.
  const superseded = new Set<string>();
  records.forEach((r) => {
    if (r.supersededBy) superseded.add(r.clerkInvitationId);
    if (r.resentFrom) superseded.add(r.resentFrom);
  });
  const userIdByEmail = new Map<string, string>();
  users.forEach((u) => {
    const e = primaryEmail(u).toLowerCase();
    if (e) userIdByEmail.set(e, u.id);
  });

  const seen = new Set<string>();
  const rows: AdminInvitationRow[] = [];
  for (const inv of [...active, ...revoked]) {
    if (seen.has(inv.id) || superseded.has(inv.id)) continue;
    seen.add(inv.id);
    const rec = recordById.get(inv.id);
    rows.push({
      id: inv.id,
      email: inv.emailAddress,
      recipientName: rec?.fullName ?? null,
      organization: null,
      role: rec ? "Candidate" : null,
      invitedAt: inv.createdAt,
      expiresAt: clerkExpiresAt(inv) ?? rec?.expiresAt ?? null,
      status: STATUS_LABEL[inv.status] ?? "Pending",
      invitedBy: rec?.invitedBy || null,
      source: rec ? (rec.importId ? "Bulk import" : "Admin panel") : "Clerk",
      resent: Boolean(rec?.resentFrom),
      recipientUserId: userIdByEmail.get(inv.emailAddress.toLowerCase()) ?? null,
    });
  }
  rows.sort((a, b) => b.invitedAt - a.invitedAt);
  return rows;
}

export async function getClerkInvitationsByIds(ids: string[]) {
  const wanted = new Set(ids);
  const all = [...(await listAllClerkInvitations()), ...(await listAllClerkInvitations("revoked"))];
  const map = new Map<string, Invitation>();
  all.forEach((i) => {
    if (wanted.has(i.id)) map.set(i.id, i);
  });
  return map;
}
