import { v } from "convex/values";
import { query, type QueryCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { principalHas, resolvePrincipal } from "./adminRbac";
import { assertScope, permittedScope } from "./adminScope";

// Usage Analytics (M9) - read-only. Every figure comes from application
// records that already exist; nothing is counted twice or stored. These
// queries return compact rows for the requested period (read through the
// `_creationTime` index, so only the period is scanned) and the Next.js
// server aggregates them (lib/adminAnalytics.ts) - raw records never reach
// the browser. Organization-scoped principals only ever receive rows of
// users who are members of an organization they may view.

const MAX_ROWS = 20000; // per source and period (reported as truncated)

// Members of the organization(s) the request is limited to, or null when the
// whole platform is in scope.
async function memberFilter(ctx: QueryCtx, token: string, organizationId: string | undefined) {
  const p = await resolvePrincipal(ctx, token);
  const scope = permittedScope(p, "analytics.view");
  assertScope(scope, "analytics.view", organizationId);
  const orgIds: string[] | null = organizationId ? [organizationId] : scope.all ? null : [...scope.orgIds];
  if (!orgIds) return { p, scope, users: null as Set<string> | null };
  const users = new Set<string>();
  for (const id of orgIds) {
    const orgId = ctx.db.normalizeId("OrganizationTable", id);
    if (!orgId) continue;
    const members = await ctx.db
      .query("OrganizationMemberTable")
      .withIndex("by_org", (q) => q.eq("organizationId", orgId))
      .collect();
    for (const m of members) users.add(m.userId);
  }
  return { p, scope, users };
}

// Who and what is in scope: users (id/name/email/registration), memberships,
// organizations, departments - the dimensions every metric is filtered by.
export const AdminGetUsageScope = query({
  args: { token: v.string(), organizationId: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { p, scope, users: allowed } = await memberFilter(ctx, args.token, args.organizationId);
    const visibleOrg = (id: string) => scope.all || scope.orgIds.has(id);

    const orgs = (await ctx.db.query("OrganizationTable").collect()).filter((o) => visibleOrg(o._id));
    const members = (await ctx.db.query("OrganizationMemberTable").collect()).filter((m) => visibleOrg(m.organizationId));
    const departments = (await ctx.db.query("OrganizationDepartmentTable").collect()).filter((d) => visibleOrg(d.organizationId));
    const users = (await ctx.db.query("UserTable").collect()).filter((u) => !allowed || allowed.has(u._id));

    return {
      platform: scope.all,
      canExport: principalHas(p, "analytics.export") || (args.organizationId ? principalHas(p, "analytics.export", args.organizationId) : false),
      users: users.map((u) => ({ id: u._id as string, name: u.name || u.email, email: u.email.toLowerCase(), createdAt: u._creationTime })),
      members: members.map((m) => ({
        userId: m.userId as string,
        organizationId: m.organizationId as string,
        departmentId: (m.departmentId ?? null) as string | null,
        seat: !!m.seatAssignedAt,
      })),
      organizations: orgs
        .map((o) => ({
          _id: o._id as string,
          name: o.name,
          status: o.status,
          createdAt: o.createdAt,
          seatCapacity: o.seatCapacity ?? null,
        }))
        .sort((a, b) => a.name.localeCompare(b.name)),
      departments: departments
        .map((d) => ({ _id: d._id as string, organizationId: d.organizationId as string, name: d.name }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    };
  },
});

type Row = { u: string; t: number };

async function rowsIn<T extends { userId?: Id<"UserTable"> | null; _creationTime: number }>(
  load: () => Promise<T[]>,
  allowed: Set<string> | null
) {
  const docs = await load();
  const rows: (Row & { doc: T })[] = [];
  for (const d of docs) {
    if (!d.userId) continue;
    if (allowed && !allowed.has(d.userId)) continue;
    rows.push({ u: d.userId, t: d._creationTime, doc: d });
  }
  return { rows, truncated: docs.length >= MAX_ROWS };
}

// Interviews in [from, to] plus the users who started one this calendar
// month (InterviewSessionTable documents are large, so they get their own
// query and read budget).
export const AdminGetUsageInterviews = query({
  args: { token: v.string(), organizationId: v.optional(v.string()), from: v.number(), to: v.number(), monthStart: v.number() },
  handler: async (ctx, args) => {
    const { users: allowed } = await memberFilter(ctx, args.token, args.organizationId);
    const start = Math.min(args.from, args.monthStart);
    const { rows, truncated } = await rowsIn(
      () =>
        ctx.db
          .query("InterviewSessionTable")
          .withIndex("by_creation_time", (q) => q.gte("_creationTime", start).lte("_creationTime", args.to))
          .take(MAX_ROWS),
      allowed
    );
    return {
      interviews: rows.filter((r) => r.t >= args.from).map((r) => ({ u: r.u, t: r.t, c: r.doc.status === "completed" })),
      monthInterviews: rows.filter((r) => r.t >= args.monthStart).map((r) => r.u),
      truncated,
    };
  },
});

// Feature activity in [from, to]: AI Study Room, Study Planner, Question
// Bank, Resume Match, Practice Coach and resume uploads.
export const AdminGetUsageFeatures = query({
  args: { token: v.string(), organizationId: v.optional(v.string()), from: v.number(), to: v.number() },
  handler: async (ctx, args) => {
    const { users: allowed } = await memberFilter(ctx, args.token, args.organizationId);
    const range = { from: args.from, to: args.to };
    let truncated = false;
    const pick = <T extends { userId?: Id<"UserTable"> | null; _creationTime: number }>(r: { rows: (Row & { doc: T })[]; truncated: boolean }) => {
      truncated = truncated || r.truncated;
      return r.rows;
    };

    const studyRoom = pick(
      await rowsIn(
        () =>
          ctx.db
            .query("studyRoomSessions")
            .withIndex("by_creation_time", (q) => q.gte("_creationTime", range.from).lte("_creationTime", range.to))
            .take(MAX_ROWS),
        allowed
      )
    );
    const studyPlans = pick(
      await rowsIn(
        () =>
          ctx.db
            .query("studyPlans")
            .withIndex("by_creation_time", (q) => q.gte("_creationTime", range.from).lte("_creationTime", range.to))
            .take(MAX_ROWS),
        allowed
      )
    );
    const qbLogs = pick(
      await rowsIn(
        () =>
          ctx.db
            .query("questionBankGenerationLogs")
            .withIndex("by_creation_time", (q) => q.gte("_creationTime", range.from).lte("_creationTime", range.to))
            .take(MAX_ROWS),
        allowed
      )
    );
    const qbCollections = pick(
      await rowsIn(
        () =>
          ctx.db
            .query("questionBankCollections")
            .withIndex("by_creation_time", (q) => q.gte("_creationTime", range.from).lte("_creationTime", range.to))
            .take(MAX_ROWS),
        allowed
      )
    );
    const resumeMatches = pick(
      await rowsIn(
        () =>
          ctx.db
            .query("ResumeMatchAnalysisTable")
            .withIndex("by_creation_time", (q) => q.gte("_creationTime", range.from).lte("_creationTime", range.to))
            .take(MAX_ROWS),
        allowed
      )
    );
    const practiceCoach = pick(
      await rowsIn(
        () =>
          ctx.db
            .query("PracticeCoachTable")
            .withIndex("by_creation_time", (q) => q.gte("_creationTime", range.from).lte("_creationTime", range.to))
            .take(MAX_ROWS),
        allowed
      )
    );
    const resumeUploads = pick(
      await rowsIn(
        () =>
          ctx.db
            .query("UserResumeTable")
            .withIndex("by_creation_time", (q) => q.gte("_creationTime", range.from).lte("_creationTime", range.to))
            .take(MAX_ROWS),
        allowed
      )
    );

    const strip = (rows: Row[]) => rows.map((r) => ({ u: r.u, t: r.t }));
    return {
      studyRoomSessions: strip(studyRoom),
      studyPlans: strip(studyPlans),
      questionBank: qbLogs.map((r) => ({ u: r.u, t: r.t, k: r.doc.kind as string })),
      questionBankCollections: qbCollections.map((r) => ({
        u: r.u,
        t: r.t,
        beginnerCount: r.doc.beginnerCount,
        intermediateCount: r.doc.intermediateCount,
        advancedCount: r.doc.advancedCount,
      })),
      resumeMatches: strip(resumeMatches),
      practiceCoach: strip(practiceCoach),
      resumeUploads: strip(resumeUploads),
      truncated,
    };
  },
});
