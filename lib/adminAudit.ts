import { api } from "@/convex/_generated/api";
import { getConvexClient } from "@/lib/adminAuth";

// Audit events for admin actions performed on Clerk from Next.js routes (M9).
// Called by trusted server code only; the actor is resolved in Convex from
// the admin session. A failed audit write is logged and never changes the
// outcome reported for the action itself.

type UserAuditEvent = {
  action: string;
  summary: string;
  result: "Success" | "Failure";
  targetId?: string;
  targetLabel?: string;
  changes?: { field: string; from?: string; to?: string }[];
  metadata?: { label: string; value: string }[];
};

export async function recordUserAudit(token: string, e: UserAuditEvent) {
  try {
    await getConvexClient().mutation(api.auditLog.AdminRecordAuditEvent, {
      token,
      action: e.action,
      summary: e.summary,
      result: e.result,
      targetType: "user",
      targetId: e.targetId,
      targetLabel: e.targetLabel,
      changes: e.changes?.length ? e.changes : undefined,
      metadata: e.metadata?.length ? e.metadata : undefined,
    });
  } catch (err) {
    console.error("Audit log write failed:", err instanceof Error ? err.message : err);
  }
}

/* ----------------------------- Directory helpers ---------------------------- */

const SORTS = ["newest", "oldest", "actor", "module"];

// Query string -> AdminListAuditEvents arguments. Dates are YYYY-MM-DD
// (UTC); "to" includes the whole day.
export function auditListArgs(sp: URLSearchParams) {
  const s = (k: string) => {
    const v = sp.get(k)?.trim();
    return v ? v.slice(0, 200) : undefined;
  };
  const day = (k: string) => {
    const v = s(k);
    if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return undefined;
    const t = Date.parse(`${v}T00:00:00Z`);
    return Number.isNaN(t) ? undefined : t;
  };
  const from = day("from");
  const toDay = day("to");
  const sort = s("sort");
  return {
    search: s("search"),
    module: s("module"),
    result: s("result"),
    actor: s("actor"),
    organizationId: s("org"),
    from,
    to: toDay === undefined ? undefined : toDay + 24 * 60 * 60 * 1000 - 1,
    sort: sort && SORTS.includes(sort) ? sort : undefined,
    page: Math.max(1, Math.floor(Number(sp.get("page")) || 1)),
  };
}

type CsvEvent = {
  id: string;
  occurredAt: number;
  actor: string;
  module: string;
  action: string;
  target: string;
  organizationName: string | null;
  result: string;
  summary: string;
};

function csvCell(v: unknown) {
  const s = v === null || v === undefined ? "" : String(v);
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function auditEventsToCsv(events: CsvEvent[]) {
  const head = ["Event ID", "Timestamp (UTC)", "Actor", "Module", "Action", "Target", "Organization", "Result", "Details"];
  const rows = events.map((e) => [
    e.id,
    new Date(e.occurredAt).toISOString(),
    e.actor,
    e.module,
    e.action,
    e.target,
    e.organizationName ?? "",
    e.result,
    e.summary,
  ]);
  return [head, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n");
}
