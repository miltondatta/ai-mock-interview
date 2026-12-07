import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { requirePermission } from "./adminRbac";

// System Health Overview (M9). Live provider checks run on the Next.js
// server (lib/systemHealth.ts) only when an administrator opens or refreshes
// the screen; their results are recorded here so the screen can show how
// many recorded checks passed in the last 30 days and the last recorded
// failure. No uptime is inferred from this - only recorded checks count.

const DAY = 24 * 60 * 60 * 1000;
const RETENTION = 30 * DAY;
const JOB_SYNC_PROVIDERS = ["himalayas", "jobicy"];
const MATCH_TRIGGERS = ["daily_cycle", "profile_update"] as const;

export const AdminGetHealthContext = query({
  args: { token: v.string(), services: v.array(v.string()) },
  handler: async (ctx, args) => {
    await requirePermission(ctx, args.token, "system_health.view");
    const now = Date.now();
    const since = now - RETENTION;
    const weekAgo = now - 7 * DAY;

    const history = await Promise.all(
      args.services.slice(0, 20).map(async (service) => {
        const rows = await ctx.db
          .query("SystemHealthCheckTable")
          .withIndex("by_service_checkedAt", (q) => q.eq("service", service).gte("checkedAt", since))
          .order("desc")
          .take(2000);
        const failure = rows.find((r) => r.status !== "Operational");
        return {
          service,
          total: rows.length,
          passed: rows.filter((r) => r.status === "Operational").length,
          lastCheckedAt: rows[0]?.checkedAt ?? null,
          lastFailure: failure ? { at: failure.checkedAt, status: failure.status, error: failure.error ?? null } : null,
        };
      })
    );

    const jobSync = await Promise.all(
      JOB_SYNC_PROVIDERS.map(async (provider) => {
        const runs = await ctx.db
          .query("jobSyncRuns")
          .withIndex("by_provider_started", (q) => q.eq("provider", provider).gte("startedAt", weekAgo))
          .order("desc")
          .take(200);
        const latest =
          runs[0] ??
          (await ctx.db
            .query("jobSyncRuns")
            .withIndex("by_provider_started", (q) => q.eq("provider", provider))
            .order("desc")
            .first());
        return {
          provider,
          status: latest?.status ?? null,
          startedAt: latest?.startedAt ?? null,
          finishedAt: latest?.finishedAt ?? null,
          failures7d: runs.filter((r) => r.status === "failed").length,
          runs7d: runs.length,
          lastSuccessAt: runs.find((r) => r.status === "success")?.finishedAt ?? null,
        };
      })
    );

    const matching = await Promise.all(
      MATCH_TRIGGERS.map(async (trigger) => {
        const runs = await ctx.db
          .query("candidateMatchRuns")
          .withIndex("by_trigger_started", (q) => q.eq("trigger", trigger).gte("startedAt", weekAgo))
          .order("desc")
          .take(500);
        return {
          trigger,
          status: runs[0]?.status ?? null,
          startedAt: runs[0]?.startedAt ?? null,
          failures7d: runs.filter((r) => r.status === "failed").length,
          runs7d: runs.length,
          lastError: runs.find((r) => r.status === "failed")?.errorMessage ?? null,
        };
      })
    );

    // Recent recorded failures across the sources that record them.
    const failures: { at: number; source: string; detail: string }[] = [];
    for (const h of history) {
      if (h.lastFailure && h.lastFailure.at >= weekAgo) {
        failures.push({ at: h.lastFailure.at, source: `Health check · ${h.service}`, detail: h.lastFailure.error ?? h.lastFailure.status });
      }
    }
    for (const j of jobSync) {
      if (j.failures7d > 0 && j.startedAt) failures.push({ at: j.startedAt, source: `Job sync · ${j.provider}`, detail: `${j.failures7d} failed run(s) in 7 days` });
    }
    for (const m of matching) {
      if (m.failures7d > 0 && m.startedAt) {
        failures.push({ at: m.startedAt, source: `Candidate matching · ${m.trigger.replace("_", " ")}`, detail: m.lastError ?? `${m.failures7d} failed run(s) in 7 days` });
      }
    }
    const auditFailures = await ctx.db
      .query("AdminAuditLogTable")
      .withIndex("by_occurredAt", (q) => q.gte("occurredAt", weekAgo))
      .order("desc")
      .take(500);
    for (const a of auditFailures.filter((x) => x.result === "Failure").slice(0, 5)) {
      failures.push({ at: a.occurredAt, source: `Admin action · ${a.module}`, detail: a.action });
    }
    const billingFailures = await ctx.db
      .query("BillingAuditLogTable")
      .withIndex("by_creation_time", (q) => q.gte("_creationTime", weekAgo))
      .order("desc")
      .take(500);
    for (const b of billingFailures.filter((x) => x.outcome === "Failed").slice(0, 5)) {
      failures.push({ at: b.createdAt, source: `Billing action · ${b.entityType}`, detail: b.action });
    }

    return {
      generatedAt: now,
      history,
      jobSync,
      matching,
      recentFailures: failures.sort((a, b) => b.at - a.at).slice(0, 12),
    };
  },
});

export const AdminRecordHealthChecks = mutation({
  args: {
    token: v.string(),
    checks: v.array(
      v.object({
        service: v.string(),
        status: v.union(v.literal("Operational"), v.literal("Degraded"), v.literal("Down")),
        responseMs: v.optional(v.number()),
        error: v.optional(v.string()),
      })
    ),
  },
  handler: async (ctx, args) => {
    await requirePermission(ctx, args.token, "system_health.view");
    const now = Date.now();
    for (const c of args.checks.slice(0, 20)) {
      await ctx.db.insert("SystemHealthCheckTable", {
        service: c.service.slice(0, 40),
        status: c.status,
        responseMs: c.responseMs,
        error: c.error?.slice(0, 300),
        checkedAt: now,
      });
    }
    // Keep 30 days of results (bounded clean-up per call).
    const old = await ctx.db
      .query("SystemHealthCheckTable")
      .withIndex("by_creation_time", (q) => q.lt("_creationTime", now - RETENTION))
      .take(200);
    for (const r of old) await ctx.db.delete(r._id);
    return { recorded: Math.min(args.checks.length, 20) };
  },
});
