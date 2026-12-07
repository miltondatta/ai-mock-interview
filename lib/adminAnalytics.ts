import { api } from "@/convex/_generated/api";
import { getConvexClient } from "@/lib/adminAuth";
import { loadUserPlans } from "@/lib/adminSubscriptions";

// Usage Analytics aggregation (M9), server side only. Convex returns compact,
// tenant-filtered rows for the period (convex/usageAnalytics.ts); this module
// applies the dashboard filters once and derives every KPI, chart and table
// from the same filtered set, so all figures stay consistent. Only aggregates
// and one page of user rows are sent to the browser.

export type RangeKey = "7d" | "30d" | "90d" | "ytd" | "custom";
export type Segment = "all" | "individual" | "organization" | "seat_holders";
export type Granularity = "day" | "week" | "month";

export type AnalyticsQuery = {
  range: RangeKey;
  from?: string; // YYYY-MM-DD (custom)
  to?: string; // YYYY-MM-DD (custom)
  organizationId?: string;
  departmentId?: string;
  plan?: string;
  segment: Segment;
  search?: string;
  page: number;
};

export class AnalyticsInputError extends Error {}

const DAY = 24 * 60 * 60 * 1000;
const RANGES: RangeKey[] = ["7d", "30d", "90d", "ytd", "custom"];
const SEGMENTS: Segment[] = ["all", "individual", "organization", "seat_holders"];
export const USER_PAGE_SIZE = 10;
export const UNKNOWN_PLAN = "Unknown (not in Clerk scan)";

export function parseAnalyticsQuery(sp: URLSearchParams): AnalyticsQuery {
  const range = (RANGES as string[]).includes(sp.get("range") ?? "") ? (sp.get("range") as RangeKey) : "30d";
  const segment = (SEGMENTS as string[]).includes(sp.get("segment") ?? "") ? (sp.get("segment") as Segment) : "all";
  const page = Math.max(1, Math.floor(Number(sp.get("page")) || 1));
  const s = (k: string) => {
    const v = sp.get(k)?.trim();
    return v ? v.slice(0, 200) : undefined;
  };
  return {
    range,
    from: s("from"),
    to: s("to"),
    organizationId: s("org"),
    departmentId: s("department"),
    plan: s("plan"),
    segment,
    search: s("search"),
    page,
  };
}

const utcDay = (t: number) => {
  const d = new Date(t);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
};

function parseDate(s: string | undefined) {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const t = Date.parse(`${s}T00:00:00Z`);
  return Number.isNaN(t) ? null : t;
}

export function resolvePeriod(q: AnalyticsQuery, now = Date.now()) {
  let from: number;
  let to = now;
  if (q.range === "custom") {
    const f = parseDate(q.from);
    const t = parseDate(q.to);
    if (f === null || t === null) throw new AnalyticsInputError("Choose a start and end date for the custom range.");
    if (f > t) throw new AnalyticsInputError("The start date must be on or before the end date.");
    if (f > now) throw new AnalyticsInputError("The custom range can't start in the future.");
    if (t - f > 731 * DAY) throw new AnalyticsInputError("Custom ranges can cover at most two years.");
    from = f;
    to = Math.min(t + DAY - 1, now);
  } else if (q.range === "ytd") {
    from = Date.UTC(new Date(now).getUTCFullYear(), 0, 1);
  } else {
    const days = q.range === "7d" ? 7 : q.range === "30d" ? 30 : 90;
    from = utcDay(now) - (days - 1) * DAY;
  }
  const span = to - from + 1;
  // Comparison window of equal length right before the period (none for YTD,
  // like the M1 dashboard).
  const prior = q.range === "ytd" ? null : { from: from - span, to: from - 1 };
  const granularity: Granularity = span <= 14 * DAY ? "day" : span <= 120 * DAY ? "week" : "month";
  const buckets: { start: number; end: number }[] = [];
  let cursor = from;
  while (cursor <= to) {
    let next: number;
    if (granularity === "day") next = cursor + DAY;
    else if (granularity === "week") next = cursor + 7 * DAY;
    else {
      const d = new Date(cursor);
      next = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
    }
    buckets.push({ start: cursor, end: Math.min(next, to + 1) });
    cursor = next;
  }
  return { from, to, prior, granularity, buckets };
}

type Row = { u: string; t: number };

export type Kpi = {
  id: string;
  label: string;
  value: number | null;
  display?: string; // formatted value when not a plain count
  prior: number | null; // same metric in the comparison window
  note?: string;
  unavailableReason?: string;
};

export async function loadUsageAnalytics(token: string, q: AnalyticsQuery, { allUsers = false } = {}) {
  const convex = getConvexClient();
  const now = Date.now();
  const period = resolvePeriod(q, now);
  const fetchFrom = period.prior?.from ?? period.from;
  const nowDate = new Date(now);
  const monthStart = Date.UTC(nowDate.getUTCFullYear(), nowDate.getUTCMonth(), 1);

  const [scope, interviewData, features] = await Promise.all([
    convex.query(api.usageAnalytics.AdminGetUsageScope, { token, organizationId: q.organizationId }),
    convex.query(api.usageAnalytics.AdminGetUsageInterviews, {
      token,
      organizationId: q.organizationId,
      from: fetchFrom,
      to: period.to,
      monthStart,
    }),
    convex.query(api.usageAnalytics.AdminGetUsageFeatures, { token, organizationId: q.organizationId, from: fetchFrom, to: period.to }),
  ]);

  /* ----------------------------- Plan (Clerk) ----------------------------- */
  let plans: Awaited<ReturnType<typeof loadUserPlans>> | null = null;
  let planUnavailableReason: string | null = null;
  if (!scope.platform) {
    planUnavailableReason = "Plan data is only available to platform-level administrators.";
  } else {
    const access = await convex.query(api.billing.AdminGetBillingAccess, { token });
    if (!access.canViewSubscriptions) {
      planUnavailableReason = "Requires the subscriptions.view permission.";
    } else {
      try {
        plans = await loadUserPlans();
      } catch (e) {
        console.error("Usage analytics: Clerk plan read failed:", e instanceof Error ? e.message : e);
        planUnavailableReason = "Clerk Billing couldn't be read. Try again later.";
      }
    }
  }
  const planOf = (email: string) => (plans ? plans.byEmail.get(email) ?? UNKNOWN_PLAN : null);

  /* ------------------------------ User scope ------------------------------ */
  const memberByUser = new Map(scope.members.map((m) => [m.userId, m]));
  const orgName = new Map(scope.organizations.map((o) => [o._id, o.name]));
  const deptName = new Map(scope.departments.map((d) => [d._id, d.name]));

  if (q.departmentId && !scope.departments.some((d) => d._id === q.departmentId && (!q.organizationId || d.organizationId === q.organizationId))) {
    throw new AnalyticsInputError("That department isn't in the selected organization.");
  }
  if (q.plan && !plans) throw new AnalyticsInputError(planUnavailableReason ?? "Plan data is unavailable.");

  const scopedUsers = scope.users.filter((u) => {
    const m = memberByUser.get(u.id);
    if (q.organizationId && m?.organizationId !== q.organizationId) return false;
    if (q.departmentId && m?.departmentId !== q.departmentId) return false;
    if (q.segment === "individual" && m) return false;
    if (q.segment === "organization" && !m) return false;
    if (q.segment === "seat_holders" && !m?.seat) return false;
    if (q.plan && planOf(u.email) !== q.plan) return false;
    return u.createdAt <= period.to;
  });
  const inScope = new Set(scopedUsers.map((u) => u.id));
  const scoped = <T extends Row>(rows: T[]) => rows.filter((r) => inScope.has(r.u));
  const cur = <T extends Row>(rows: T[]) => rows.filter((r) => r.t >= period.from && r.t <= period.to);
  const pri = <T extends Row>(rows: T[]) => (period.prior ? rows.filter((r) => r.t >= period.prior!.from && r.t <= period.prior!.to) : []);
  const distinct = (rows: Row[]) => new Set(rows.map((r) => r.u)).size;

  const interviews = scoped(interviewData.interviews);
  const sets = {
    studyRoom: scoped(features.studyRoomSessions),
    studyPlans: scoped(features.studyPlans),
    questionBank: scoped(features.questionBank),
    qbCollections: scoped(features.questionBankCollections),
    resumeMatches: scoped(features.resumeMatches),
    practiceCoach: scoped(features.practiceCoach),
    resumeUploads: scoped(features.resumeUploads),
  };
  const allActivity = (pick: <T extends Row>(r: T[]) => T[]) => [
    ...pick(interviews),
    ...pick(sets.studyRoom),
    ...pick(sets.studyPlans),
    ...pick(sets.questionBank),
    ...pick(sets.resumeMatches),
    ...pick(sets.practiceCoach),
    ...pick(sets.resumeUploads),
  ];
  const activeCur = allActivity(cur);
  const activePri = allActivity(pri);
  const withPrior = (n: (pick: typeof cur) => number) => ({ value: n(cur), prior: period.prior ? n(pri) : null });

  /* ---------------------------------- KPIs --------------------------------- */
  const registrationsIn = (a: number, b: number) => scopedUsers.filter((u) => u.createdAt >= a && u.createdAt <= b).length;
  const visibleOrgs = scope.organizations.filter((o) => !q.organizationId || o._id === q.organizationId);
  const seatOrgs = visibleOrgs.filter((o) => o.seatCapacity !== null && o.status !== "Archived");
  const seatCapacity = seatOrgs.reduce((s, o) => s + (o.seatCapacity ?? 0), 0);
  const seatsAssigned = scope.members.filter((m) => m.seat && seatOrgs.some((o) => o._id === m.organizationId)).length;
  const monthInterviews = interviewData.monthInterviews.filter((u) => inScope.has(u)).length;

  const k = (id: string, label: string, v: { value: number; prior: number | null }, note?: string): Kpi => ({ id, label, ...v, note });
  const kpis: Kpi[] = [
    k("totalInterviews", "Total Interviews", withPrior((p) => p(interviews).length)),
    k("completedInterviews", "Completed Interviews", withPrior((p) => p(interviews).filter((i) => i.c).length)),
    { id: "monthlyConsumption", label: "Monthly Interview Consumption", value: monthInterviews, prior: null, note: "This calendar month" },
    { id: "aiUsage", label: "AI Usage (tokens)", value: null, prior: null, unavailableReason: "Token usage isn't recorded" },
    k("resumeUploads", "Resume Uploads", withPrior((p) => p(sets.resumeUploads).length)),
    { id: "storageConsumption", label: "Storage Consumption", value: null, prior: null, unavailableReason: "ImageKit storage isn't tracked" },
    k("studyPlannerUsers", "Active Study Planner Users", withPrior((p) => distinct(p(sets.studyPlans))), "Users who created a study plan"),
    k("studyRoomSessions", "Study Room Sessions", withPrior((p) => p(sets.studyRoom).length)),
    k("questionBankUsage", "Question Bank Usage", withPrior((p) => p(sets.questionBank).length), "Question & answer generations"),
    {
      id: "totalUsers",
      label: "Total Registered Users",
      value: scopedUsers.length,
      prior: period.prior ? scopedUsers.filter((u) => u.createdAt < period.from).length : null,
    },
    k("activeUsers", "Active Users", { value: distinct(activeCur), prior: period.prior ? distinct(activePri) : null }, "Used at least one tracked feature"),
    k("newRegistrations", "New Registrations", {
      value: registrationsIn(period.from, period.to),
      prior: period.prior ? registrationsIn(period.prior.from, period.prior.to) : null,
    }),
    k("resumeMatches", "Job Matching (Resume Match)", withPrior((p) => p(sets.resumeMatches).length), "Saved resume match analyses"),
    k("practiceCoach", "Practice Coach Sessions", withPrior((p) => p(sets.practiceCoach).length)),
    {
      id: "organizations",
      label: "Organizations",
      value: visibleOrgs.filter((o) => o.status !== "Archived").length,
      prior: null,
      note: `${visibleOrgs.filter((o) => o.createdAt >= period.from && o.createdAt <= period.to).length} created in this period`,
    },
    {
      id: "seatUtilization",
      label: "Seat Utilization",
      value: seatCapacity > 0 ? Math.round((seatsAssigned / seatCapacity) * 1000) / 10 : null,
      display: seatCapacity > 0 ? `${Math.round((seatsAssigned / seatCapacity) * 1000) / 10}%` : undefined,
      prior: null,
      note: seatCapacity > 0 ? `${seatsAssigned.toLocaleString()} of ${seatCapacity.toLocaleString()} seats (current)` : undefined,
      unavailableReason: seatCapacity > 0 ? undefined : "No seat capacity configured",
    },
  ];

  /* --------------------------------- Trends -------------------------------- */
  const inBucket = (t: number, b: { start: number; end: number }) => t >= b.start && t < b.end;
  const curInterviews = cur(interviews);
  const trends = period.buckets.map((b) => ({
    start: b.start,
    totalInterviews: curInterviews.filter((i) => inBucket(i.t, b)).length,
    completedInterviews: curInterviews.filter((i) => i.c && inBucket(i.t, b)).length,
    registrations: scopedUsers.filter((u) => inBucket(u.createdAt, b)).length,
    newOrganizations: visibleOrgs.filter((o) => inBucket(o.createdAt, b)).length,
    studyRoomSessions: cur(sets.studyRoom).filter((r) => inBucket(r.t, b)).length,
    questionBank: cur(sets.questionBank).filter((r) => inBucket(r.t, b)).length,
    studyPlans: cur(sets.studyPlans).filter((r) => inBucket(r.t, b)).length,
    resumeMatches: cur(sets.resumeMatches).filter((r) => inBucket(r.t, b)).length,
  }));

  /* ------------------------------ Comparisons ------------------------------ */
  // By organization (or by department when one organization is selected).
  const groupOf = (userId: string) => {
    const m = memberByUser.get(userId);
    if (q.organizationId) return m?.departmentId ? deptName.get(m.departmentId) ?? "Unknown department" : "No department";
    return m ? orgName.get(m.organizationId) ?? "Unknown organization" : "Individual Users";
  };
  const groupCounts = new Map<string, number>();
  for (const i of curInterviews) groupCounts.set(groupOf(i.u), (groupCounts.get(groupOf(i.u)) ?? 0) + 1);
  const comparison = [...groupCounts.entries()]
    .map(([group, count]) => ({ group, interviews: count }))
    .sort((a, b) => b.interviews - a.interviews)
    .slice(0, 8);

  const difficulties = [
    ["beginner", "Beginner"],
    ["intermediate", "Intermediate"],
    ["advanced", "Advanced"],
  ] as const;
  const curCollections = cur(sets.qbCollections);
  const countKey = {
    beginner: "beginnerCount",
    intermediate: "intermediateCount",
    advanced: "advancedCount",
  } as const;
  const questionBankDistribution = difficulties.map(([id, label]) => ({
    label,
    count: curCollections.reduce((sum, c) => sum + c[countKey[id]], 0),
  }));

  const featureAdoption = [
    { feature: "AI Mock Interview", users: distinct(curInterviews) },
    { feature: "AI Study Room", users: distinct(cur(sets.studyRoom)) },
    { feature: "Study Planner", users: distinct(cur(sets.studyPlans)) },
    { feature: "Question Bank", users: distinct(cur(sets.questionBank)) },
    { feature: "Resume Match", users: distinct(cur(sets.resumeMatches)) },
    { feature: "Practice Coach", users: distinct(cur(sets.practiceCoach)) },
    { feature: "Resume Uploads", users: distinct(cur(sets.resumeUploads)) },
  ];

  const planCounts = new Map<string, number>();
  if (plans) for (const u of scopedUsers) planCounts.set(planOf(u.email)!, (planCounts.get(planOf(u.email)!) ?? 0) + 1);
  const planDistribution = plans ? [...planCounts.entries()].map(([plan, users]) => ({ plan, users })).sort((a, b) => b.users - a.users) : null;

  /* --------------------------------- Tables -------------------------------- */
  const perUser = new Map<string, { interviews: number; completed: number; last: number | null }>();
  for (const r of activeCur) {
    const e = perUser.get(r.u) ?? { interviews: 0, completed: 0, last: null };
    e.last = Math.max(e.last ?? 0, r.t);
    perUser.set(r.u, e);
  }
  for (const i of curInterviews) {
    const e = perUser.get(i.u)!;
    e.interviews++;
    if (i.c) e.completed++;
  }
  const activeSet = new Set(activeCur.map((r) => r.u));

  const organizationRows = visibleOrgs
    .map((o) => {
      const ids = scopedUsers.filter((u) => memberByUser.get(u.id)?.organizationId === o._id).map((u) => u.id);
      const set = new Set(ids);
      return {
        organization: o.name,
        status: o.status,
        members: ids.length,
        activeUsers: ids.filter((id) => activeSet.has(id)).length,
        interviews: curInterviews.filter((i) => set.has(i.u)).length,
        completed: curInterviews.filter((i) => i.c && set.has(i.u)).length,
        seatsAssigned: scope.members.filter((m) => m.organizationId === o._id && m.seat).length,
        seatCapacity: o.seatCapacity,
      };
    })
    .sort((a, b) => b.interviews - a.interviews || a.organization.localeCompare(b.organization));

  const departmentRows = scope.departments
    .filter((d) => (!q.organizationId || d.organizationId === q.organizationId) && (!q.departmentId || d._id === q.departmentId))
    .map((d) => {
      const ids = scopedUsers.filter((u) => memberByUser.get(u.id)?.departmentId === d._id).map((u) => u.id);
      const set = new Set(ids);
      return {
        department: d.name,
        organization: orgName.get(d.organizationId) ?? "Unknown organization",
        members: ids.length,
        activeUsers: ids.filter((id) => activeSet.has(id)).length,
        interviews: curInterviews.filter((i) => set.has(i.u)).length,
      };
    })
    .sort((a, b) => b.interviews - a.interviews || a.department.localeCompare(b.department));

  const search = q.search?.toLowerCase() ?? "";
  const allUserRows = scopedUsers
    .filter((u) => !search || u.name.toLowerCase().includes(search) || u.email.includes(search))
    .map((u) => {
      const m = memberByUser.get(u.id);
      const s = perUser.get(u.id);
      return {
        user: u.name,
        organization: m ? orgName.get(m.organizationId) ?? "—" : "—",
        plan: planOf(u.email),
        interviews: s?.interviews ?? 0,
        completed: s?.completed ?? 0,
        lastActive: s?.last ?? null,
      };
    })
    .sort((a, b) => b.interviews - a.interviews || (b.lastActive ?? 0) - (a.lastActive ?? 0) || a.user.localeCompare(b.user));
  const pageCount = Math.max(1, Math.ceil(allUserRows.length / USER_PAGE_SIZE));
  const page = Math.min(q.page, pageCount);

  const planRows = plans
    ? [...planCounts.keys()]
        .map((plan) => {
          const ids = new Set(scopedUsers.filter((u) => planOf(u.email) === plan).map((u) => u.id));
          const count = curInterviews.filter((i) => ids.has(i.u)).length;
          return { plan, subscribers: ids.size, interviews: count, avgPerUser: ids.size ? Math.round((count / ids.size) * 100) / 100 : 0 };
        })
        .sort((a, b) => b.subscribers - a.subscribers)
    : null;

  return {
    generatedAt: now,
    period: { from: period.from, to: period.to, granularity: period.granularity, hasPrior: !!period.prior },
    filters: q,
    options: {
      platform: scope.platform,
      organizations: scope.organizations.map((o) => ({ _id: o._id, name: o.name, status: o.status })),
      departments: scope.departments,
      plans: plans ? [...new Set(plans.byEmail.values()), ...(plans.complete ? [] : [UNKNOWN_PLAN])].sort() : null,
    },
    access: { canExport: scope.canExport },
    planInfo: {
      available: !!plans,
      reason: planUnavailableReason,
      complete: plans?.complete ?? false,
      snapshotAt: plans?.snapshotAt ?? null,
    },
    truncated: interviewData.truncated || features.truncated,
    kpis,
    trends,
    comparison: { by: q.organizationId ? "department" : "organization", rows: comparison },
    questionBankDistribution,
    featureAdoption: featureAdoption.map((f) => ({ ...f, share: scopedUsers.length ? Math.round((f.users / scopedUsers.length) * 1000) / 10 : 0 })),
    planDistribution,
    tables: {
      organizations: organizationRows,
      departments: departmentRows,
      users: {
        rows: allUsers ? allUserRows : allUserRows.slice((page - 1) * USER_PAGE_SIZE, page * USER_PAGE_SIZE),
        total: allUserRows.length,
        page,
        pageCount,
      },
      plans: planRows,
    },
  };
}

export type UsageAnalyticsData = Awaited<ReturnType<typeof loadUsageAnalytics>>;

/* ---------------------------------- CSV ---------------------------------- */

function csvCell(v: unknown) {
  const s = v === null || v === undefined ? "" : String(v);
  // Neutralise spreadsheet formulas and quote when needed.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}
const csvLine = (cells: unknown[]) => cells.map(csvCell).join(",");
const iso = (t: number | null) => (t ? new Date(t).toISOString().slice(0, 10) : "");

export function analyticsToCsv(d: UsageAnalyticsData) {
  const lines: string[] = [];
  lines.push(csvLine(["VivaLoops usage report"]));
  lines.push(csvLine(["Period", `${iso(d.period.from)} to ${iso(d.period.to)}`]));
  lines.push(csvLine(["Generated", new Date(d.generatedAt).toISOString()]));
  lines.push("");
  lines.push(csvLine(["Metric", "Value", "Previous period", "Note"]));
  for (const k of d.kpis) lines.push(csvLine([k.label, k.display ?? k.value ?? "Unavailable", k.prior ?? "", k.unavailableReason ?? k.note ?? ""]));
  lines.push("");
  lines.push(csvLine(["Organization", "Status", "Members", "Active users", "Interviews", "Completed", "Seats assigned", "Seat capacity"]));
  for (const r of d.tables.organizations) {
    lines.push(csvLine([r.organization, r.status, r.members, r.activeUsers, r.interviews, r.completed, r.seatsAssigned, r.seatCapacity ?? "Not configured"]));
  }
  lines.push("");
  lines.push(csvLine(["Department", "Organization", "Members", "Active users", "Interviews"]));
  for (const r of d.tables.departments) lines.push(csvLine([r.department, r.organization, r.members, r.activeUsers, r.interviews]));
  if (d.tables.plans) {
    lines.push("");
    lines.push(csvLine(["Plan", "Users", "Interviews", "Avg per user"]));
    for (const r of d.tables.plans) lines.push(csvLine([r.plan, r.subscribers, r.interviews, r.avgPerUser]));
  }
  lines.push("");
  lines.push(csvLine(["User", "Organization", "Plan", "Interviews", "Completed", "Last active"]));
  for (const r of d.tables.users.rows) lines.push(csvLine([r.user, r.organization, r.plan ?? "", r.interviews, r.completed, iso(r.lastActive)]));
  return lines.join("\r\n");
}
