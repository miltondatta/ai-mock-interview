import { internalMutation, mutation, query, QueryCtx, MutationCtx } from "./_generated/server";
import { v } from "convex/values";
import { Id } from "./_generated/dataModel";
import { auditValue, recordAudit, type AuditChange } from "./auditLog";
import { readSecuritySettings, SECURITY_KEYS } from "./settingsCatalog";

// Password hashing lives in the Next.js API routes (Node `crypto`). Convex only
// stores/reads the resulting salt + digest and mints opaque session tokens.

const SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 hours (default; M10 Security Settings may shorten it)

// M10 Security Settings for the admin login, read from AdminSettingsTable.
async function getAdminSecuritySettings(ctx: QueryCtx | MutationCtx) {
  const keys = Object.values(SECURITY_KEYS) as string[];
  const rows = await ctx.db.query("AdminSettingsTable").collect();
  return readSecuritySettings(Object.fromEntries(rows.filter((r) => keys.includes(r.key)).map((r) => [r.key, r.value])));
}

async function findSession(ctx: QueryCtx | MutationCtx, token: string) {
  const rows = await ctx.db
    .query("AdminSessionTable")
    .filter((q) => q.eq(q.field("token"), token))
    .collect();
  const session = rows[0];
  if (!session || session.expiresAt < Date.now()) return null;
  return session;
}

// Throws for any request that doesn't carry a live admin session token. Every
// data-facing admin function funnels through this so the Convex endpoints can't
// be used to read the user base without a valid panel login.
// Exported so admin-managed modules (convex/Jobs.ts) use the same check.
export async function requireSession(ctx: QueryCtx | MutationCtx, token: string) {
  const session = await findSession(ctx, token);
  if (!session) throw new Error("Unauthorized");
  return session;
}

async function getAdmin(ctx: QueryCtx | MutationCtx) {
  const rows = await ctx.db.query("AdminTable").collect();
  return rows[0] ?? null;
}

/* ----------------------------- Authentication ----------------------------- */

// Returns the stored credential row for the login route to verify against.
// Returns null when no admin has been provisioned yet (the login route then
// seeds one with the temporary password).
export const GetAdminCredentials = query({
  args: { username: v.string() },
  handler: async (ctx, args) => {
    const admin = await getAdmin(ctx);
    if (!admin || admin.username !== args.username) return null;
    return {
      username: admin.username,
      passwordHash: admin.passwordHash,
      passwordSalt: admin.passwordSalt,
      mustChangePassword: admin.mustChangePassword,
    };
  },
});

// Idempotent - creates the admin row only if none exists yet.
export const SeedAdmin = mutation({
  args: {
    username: v.string(),
    passwordHash: v.string(),
    passwordSalt: v.string(),
  },
  handler: async (ctx, args) => {
    const existing = await getAdmin(ctx);
    if (existing) return existing._id;
    return await ctx.db.insert("AdminTable", {
      username: args.username,
      passwordHash: args.passwordHash,
      passwordSalt: args.passwordSalt,
      mustChangePassword: true,
      updatedAt: Date.now(),
    });
  },
});

export const UpdateAdminPassword = mutation({
  args: {
    token: v.string(),
    passwordHash: v.string(),
    passwordSalt: v.string(),
  },
  handler: async (ctx, args) => {
    await requireSession(ctx, args.token);
    const admin = await getAdmin(ctx);
    if (!admin) throw new Error("Admin not found");
    const now = Date.now();
    await ctx.db.patch(admin._id, {
      passwordHash: args.passwordHash,
      passwordSalt: args.passwordSalt,
      mustChangePassword: false,
      updatedAt: now,
      passwordChangedAt: now,
    });
    // M10: a password change signs out every other admin session; the session
    // that made the change stays signed in.
    const sessions = await ctx.db.query("AdminSessionTable").collect();
    const others = sessions.filter((s) => s.token !== args.token);
    await Promise.all(others.map((s) => ctx.db.delete(s._id)));
    await recordAudit(ctx, {
      module: "Administrator Account",
      action: "Password changed",
      summary:
        others.length > 0
          ? `Administrator password changed; ${others.length} other session${others.length === 1 ? "" : "s"} signed out.`
          : "Administrator password changed.",
      targetType: "admin_account",
      targetLabel: admin.username,
    });
  },
});

export const CreateSession = mutation({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    const now = Date.now();
    // Opportunistic cleanup of expired rows so the table doesn't grow forever.
    const stale = await ctx.db
      .query("AdminSessionTable")
      .filter((q) => q.lt(q.field("expiresAt"), now))
      .collect();
    await Promise.all(stale.map((s) => ctx.db.delete(s._id)));

    // M10 Security Settings: session length (1-8 h, default 8 h) and the
    // optional concurrent-session limit (oldest live sessions are ended).
    const security = await getAdminSecuritySettings(ctx);
    const ttl = Math.min(security.sessionHours * 60 * 60 * 1000, SESSION_TTL_MS);
    await ctx.db.insert("AdminSessionTable", {
      token: args.token,
      createdAt: now,
      expiresAt: now + ttl,
    });
    if (security.maxSessions !== null) {
      const live = (await ctx.db.query("AdminSessionTable").collect())
        .filter((s) => s.expiresAt >= now)
        .sort((a, b) => b.createdAt - a.createdAt);
      await Promise.all(live.slice(security.maxSessions).map((s) => ctx.db.delete(s._id)));
    }
    return { expiresAt: now + ttl };
  },
});

export const DeleteSession = mutation({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    const rows = await ctx.db
      .query("AdminSessionTable")
      .filter((q) => q.eq(q.field("token"), args.token))
      .collect();
    await Promise.all(rows.map((s) => ctx.db.delete(s._id)));
  },
});

// Used by the protected admin layout to gate every panel page.
export const VerifySession = query({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    const session = await findSession(ctx, args.token);
    if (!session) return null;
    const admin = await getAdmin(ctx);
    return {
      username: admin?.username ?? "admin",
      mustChangePassword: admin?.mustChangePassword ?? false,
      // M10 My Profile - shown in the admin header and sidebar.
      displayName: admin?.displayName ?? null,
      imageUrl: admin?.imageStorageId ? await ctx.storage.getUrl(admin.imageStorageId) : null,
    };
  },
});

/* -------------------------------- Dashboard ------------------------------- */

export const GetDashboardStats = query({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    await requireSession(ctx, args.token);

    const users = await ctx.db.query("UserTable").collect();
    const interviews = await ctx.db.query("InterviewSessionTable").collect();
    const plans = await ctx.db.query("AdminPlanTable").collect();

    const now = Date.now();
    const weekAgo = now - 7 * 24 * 60 * 60 * 1000;
    const completed = interviews.filter((i) => i.status === "completed");

    const userName = new Map(users.map((u) => [u._id, u.name || u.email]));

    const recentUsers = [...users]
      .sort((a, b) => b._creationTime - a._creationTime)
      .slice(0, 5)
      .map((u) => ({
        _id: u._id,
        name: u.name,
        email: u.email,
        imageUrl: u.imageUrl,
        joinedAt: u._creationTime,
      }));

    const recentInterviews = [...interviews]
      .sort((a, b) => b._creationTime - a._creationTime)
      .slice(0, 6)
      .map((i) => ({
        _id: i._id,
        jobTitle: i.jobTitle || (i.resumeFileName ? "Resume-based interview" : "Interview"),
        status: i.status,
        level: i.level ?? null,
        userName: userName.get(i.userId) ?? "Unknown",
        createdAt: i._creationTime,
      }));

    return {
      totalUsers: users.length,
      totalInterviews: interviews.length,
      completedInterviews: completed.length,
      draftInterviews: interviews.length - completed.length,
      interviewsLast7Days: interviews.filter((i) => i._creationTime >= weekAgo).length,
      newUsersLast7Days: users.filter((u) => u._creationTime >= weekAgo).length,
      activePlans: plans.filter((p) => p.active).length,
      recentUsers,
      recentInterviews,
    };
  },
});

// M1 Admin Dashboard overview. Read-only, admin-session protected. Every
// figure here is derived from data that already exists (UserTable,
// InterviewSessionTable, JobMatchingConfigAuditTable, jobSyncRuns); metrics
// without a backing data source (organizations, subscriptions, revenue,
// invitations, seats) are deliberately not returned so the UI can show them
// as unavailable instead of inventing numbers.
const DAY_MS = 24 * 60 * 60 * 1000;
const JOB_SYNC_PROVIDERS = ["himalayas", "jobicy"];

export const GetAdminDashboardOverview = query({
  args: {
    token: v.string(),
    range: v.union(v.literal("7d"), v.literal("30d"), v.literal("90d"), v.literal("ytd")),
  },
  handler: async (ctx, args) => {
    await requireSession(ctx, args.token);

    const now = Date.now();

    // Period window + equal-width buckets for the trend charts.
    let start: number;
    let buckets: { start: number; end: number }[] = [];
    if (args.range === "ytd") {
      const d = new Date(now);
      start = Date.UTC(d.getUTCFullYear(), 0, 1);
      for (let m = 0; m <= d.getUTCMonth(); m++) {
        const bStart = Date.UTC(d.getUTCFullYear(), m, 1);
        const bEnd = Math.min(Date.UTC(d.getUTCFullYear(), m + 1, 1), now);
        buckets.push({ start: bStart, end: bEnd });
      }
    } else {
      const days = args.range === "7d" ? 7 : args.range === "30d" ? 30 : 90;
      const count = args.range === "7d" ? 7 : 6;
      start = now - days * DAY_MS;
      const width = (now - start) / count;
      buckets = Array.from({ length: count }, (_, i) => ({
        start: Math.round(start + i * width),
        end: Math.round(start + (i + 1) * width),
      }));
    }
    const periodMs = now - start;
    // Comparison window of the same length immediately before the period.
    // Year-to-date has no comparison (shown as a YTD total instead).
    const priorStart = args.range === "ytd" ? null : start - periodMs;

    const users = await ctx.db.query("UserTable").collect();
    const interviews = await ctx.db.query("InterviewSessionTable").collect();
    const organizations = await ctx.db.query("OrganizationTable").collect();

    const inRange = (t: number, a: number, b: number) => t >= a && t < b;

    const newUsers = users.filter((u) => inRange(u._creationTime, start, now + 1)).length;
    const priorNewUsers =
      priorStart === null ? null : users.filter((u) => inRange(u._creationTime, priorStart, start)).length;

    const totalOrganizations = organizations.length;
    const newOrganizations = organizations.filter((o) => inRange(o.createdAt, start, now + 1)).length;
    const priorNewOrganizations =
      priorStart === null ? null : organizations.filter((o) => inRange(o.createdAt, priorStart, start)).length;

    // "Active" = started at least one interview in the window.
    const activeIn = (a: number, b: number) =>
      new Set(interviews.filter((i) => inRange(i._creationTime, a, b)).map((i) => i.userId)).size;
    const activeUsers = activeIn(start, now + 1);
    const priorActiveUsers = priorStart === null ? null : activeIn(priorStart, start);

    // Completed interviews, attributed to the time the interview was created
    // (there is no separate completion timestamp).
    const completed = interviews.filter((i) => i.status === "completed");
    const completedInterviews = completed.filter((i) => inRange(i._creationTime, start, now + 1)).length;
    const priorCompletedInterviews =
      priorStart === null ? null : completed.filter((i) => inRange(i._creationTime, priorStart, start)).length;

    const registrationTrend = buckets.map((b) => ({
      start: b.start,
      value: users.filter((u) => inRange(u._creationTime, b.start, b.end + (b.end >= now ? 1 : 0))).length,
    }));
    const interviewActivity = buckets.map((b) => ({
      start: b.start,
      value: completed.filter((i) => inRange(i._creationTime, b.start, b.end + (b.end >= now ? 1 : 0))).length,
    }));

    const interviewCounts = new Map<string, number>();
    for (const i of interviews) interviewCounts.set(i.userId, (interviewCounts.get(i.userId) ?? 0) + 1);

    const recentUsers = [...users]
      .sort((a, b) => b._creationTime - a._creationTime)
      .slice(0, 5)
      .map((u) => ({
        _id: u._id,
        name: u.name,
        email: u.email,
        joinedAt: u._creationTime,
        interviews: interviewCounts.get(u._id) ?? 0,
      }));

    // General admin audit log (M9): covers organizations, RBAC, plans,
    // settings and support, so new/updated organizations show up here too.
    const audit = await ctx.db
      .query("AdminAuditLogTable")
      .withIndex("by_occurredAt")
      .order("desc")
      .take(5);
    const recentAdminActivities = audit.map((a) => ({
      _id: a._id,
      actor: a.actor,
      action: a.action,
      summary: a.summary,
      occurredAt: a.occurredAt,
    }));

    const jobSync = await Promise.all(
      JOB_SYNC_PROVIDERS.map(async (provider) => {
        const rows = await ctx.db
          .query("jobSyncRuns")
          .withIndex("by_provider_started", (q) => q.eq("provider", provider))
          .order("desc")
          .take(1);
        const run = rows[0];
        return {
          provider,
          status: run?.status ?? null,
          startedAt: run?.startedAt ?? null,
          finishedAt: run?.finishedAt ?? null,
        };
      })
    );

    return {
      range: args.range,
      periodStart: start,
      generatedAt: now,
      totalUsers: users.length,
      newUsers,
      priorNewUsers,
      totalOrganizations,
      newOrganizations,
      priorNewOrganizations,
      activeUsers,
      priorActiveUsers,
      completedInterviews,
      priorCompletedInterviews,
      registrationTrend,
      interviewActivity,
      recentUsers,
      recentAdminActivities,
      jobSync,
    };
  },
});

/* ---------------------------------- Users -------------------------------- */

export const ListUsers = query({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    await requireSession(ctx, args.token);

    const users = await ctx.db.query("UserTable").collect();
    const interviews = await ctx.db.query("InterviewSessionTable").collect();

    const byUser = new Map<
      Id<"UserTable">,
      { total: number; completed: number; last: number }
    >();
    for (const i of interviews) {
      const entry = byUser.get(i.userId) ?? { total: 0, completed: 0, last: 0 };
      entry.total += 1;
      if (i.status === "completed") entry.completed += 1;
      entry.last = Math.max(entry.last, i._creationTime);
      byUser.set(i.userId, entry);
    }

    return users
      .map((u) => {
        const stats = byUser.get(u._id);
        return {
          _id: u._id,
          name: u.name,
          email: u.email,
          imageUrl: u.imageUrl,
          joinedAt: u._creationTime,
          interviewCount: stats?.total ?? 0,
          completedCount: stats?.completed ?? 0,
          lastInterviewAt: stats?.last ?? null,
        };
      })
      .sort((a, b) => b.joinedAt - a.joinedAt);
  },
});

/* ---------------------- User Management (M2, admin-only) ------------------ */
// Identity (name, email, avatar, sign-in, status) is owned by Clerk and handled
// in the Next.js admin API routes. These functions only read/write the
// application-side records that already exist: UserTable (the same row
// users.CreateNewUser creates on sign-in, de-duplicated by email) and the phone
// field of UserProfileTable. No new tables or fields.

async function findUserRowByEmail(ctx: QueryCtx | MutationCtx, email: string) {
  const exact = await ctx.db
    .query("UserTable")
    .filter((q) => q.eq(q.field("email"), email))
    .first();
  if (exact) return exact;
  // Case-insensitive fallback so admin-entered emails still match.
  const lower = email.trim().toLowerCase();
  const all = await ctx.db.query("UserTable").collect();
  return all.find((u) => u.email.trim().toLowerCase() === lower) ?? null;
}

export const AdminFindUserByEmail = query({
  args: { token: v.string(), email: v.string() },
  handler: async (ctx, args) => {
    await requireSession(ctx, args.token);
    const user = await findUserRowByEmail(ctx, args.email);
    if (!user) return null;
    return {
      _id: user._id,
      name: user.name,
      email: user.email,
      imageUrl: user.imageUrl,
      joinedAt: user._creationTime,
    };
  },
});

export const AdminFindUserById = query({
  args: { token: v.string(), userId: v.id("UserTable") },
  handler: async (ctx, args) => {
    await requireSession(ctx, args.token);
    const user = await ctx.db.get(args.userId);
    if (!user) return null;
    return {
      _id: user._id,
      name: user.name,
      email: user.email,
      imageUrl: user.imageUrl,
      joinedAt: user._creationTime,
    };
  },
});

// Creates the application user row if it doesn't exist yet (matched by email,
// exactly like users.CreateNewUser so the user's own first sign-in reuses it),
// otherwise updates the name. Optionally sets the profile phone number
// ("" clears it). Returns the UserTable id.
export const AdminSaveUserRecord = mutation({
  args: {
    token: v.string(),
    email: v.string(),
    name: v.string(),
    imageUrl: v.optional(v.string()),
    phone: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireSession(ctx, args.token);
    const now = Date.now();
    const name = args.name.trim();

    let user = await findUserRowByEmail(ctx, args.email);
    let userId: Id<"UserTable">;
    if (user) {
      userId = user._id;
      const patch: Partial<{ name: string; imageUrl: string }> = {};
      if (name && user.name !== name) patch.name = name;
      if (args.imageUrl && !user.imageUrl) patch.imageUrl = args.imageUrl;
      if (Object.keys(patch).length > 0) await ctx.db.patch(userId, patch);
    } else {
      userId = await ctx.db.insert("UserTable", {
        email: args.email.trim(),
        name,
        imageUrl: args.imageUrl ?? "",
      });
      user = await ctx.db.get(userId);
    }

    if (args.phone !== undefined) {
      const phone = args.phone.trim();
      const profile = await ctx.db
        .query("UserProfileTable")
        .withIndex("by_user", (q) => q.eq("userId", userId))
        .first();
      if (profile) {
        if ((profile.phone ?? "") !== phone) {
          await ctx.db.patch(profile._id, { phone: phone || undefined, updatedAt: now });
        }
      } else if (phone) {
        // Only create a profile row when there is something to store.
        await ctx.db.insert("UserProfileTable", { userId, phone, updatedAt: now, createdAt: now });
      }
    }

    return userId;
  },
});

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

// Everything the User Details screen shows that lives in Convex: profile phone,
// usage counts and the raw timestamps the Activity tab is built from.
export const AdminGetUserDetail = query({
  args: { token: v.string(), userId: v.id("UserTable") },
  handler: async (ctx, args) => {
    await requireSession(ctx, args.token);
    const user = await ctx.db.get(args.userId);
    if (!user) return null;

    const profile = await ctx.db
      .query("UserProfileTable")
      .withIndex("by_user", (q) => q.eq("userId", args.userId))
      .first();

    const interviews = await ctx.db
      .query("InterviewSessionTable")
      .filter((q) => q.eq(q.field("userId"), args.userId))
      .collect();
    const resumes = await ctx.db
      .query("UserResumeTable")
      .withIndex("by_user", (q) => q.eq("userId", args.userId))
      .collect();
    const studyPlans = await ctx.db
      .query("studyPlans")
      .withIndex("by_user", (q) => q.eq("userId", args.userId))
      .collect();
    const studyRooms = await ctx.db
      .query("studyRooms")
      .withIndex("by_user", (q) => q.eq("userId", args.userId))
      .collect();
    const studyRoomSessions = await ctx.db
      .query("studyRoomSessions")
      .withIndex("by_user", (q) => q.eq("userId", args.userId))
      .collect();

    const now = Date.now();
    const weeklyInterviews = Array.from({ length: 6 }, (_, i) => {
      const start = now - (6 - i) * WEEK_MS;
      const end = start + WEEK_MS;
      return {
        start,
        value: interviews.filter((x) => x._creationTime >= start && x._creationTime < end + (i === 5 ? 1 : 0)).length,
      };
    });

    const recentResumes = await Promise.all(
      [...resumes]
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, 5)
        .map(async (r) => {
          const doc = await ctx.db.get(r.resumeId);
          return { at: r.createdAt, fileName: doc?.fileName ?? "Resume" };
        })
    );

    return {
      _id: user._id,
      name: user.name,
      email: user.email,
      imageUrl: user.imageUrl,
      joinedAt: user._creationTime,
      phone: profile?.phone ?? null,
      profileUpdatedAt: profile?.updatedAt ?? null,
      usage: {
        interviewSessions: interviews.length,
        completedInterviews: interviews.filter((i) => i.status === "completed").length,
        resumeUploads: resumes.length,
        studyPlans: studyPlans.length,
        studyRooms: studyRooms.length,
        studyRoomSessions: studyRoomSessions.length,
        weeklyInterviews,
      },
      recentInterviews: [...interviews]
        .sort((a, b) => b._creationTime - a._creationTime)
        .slice(0, 8)
        .map((i) => ({
          at: i._creationTime,
          title: i.jobTitle || (i.resumeFileName ? "Resume-based interview" : "Interview"),
          status: i.status,
        })),
      recentResumes,
      recentStudyPlans: [...studyPlans]
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, 5)
        .map((p) => ({ at: p.createdAt, title: p.title })),
      recentStudyRoomSessions: [...studyRoomSessions]
        .sort((a, b) => b.startedAt - a.startedAt)
        .slice(0, 5)
        .map((s) => ({ at: s.startedAt, status: s.status })),
    };
  },
});

/* ------------------------------- Subscription ---------------------------- */

const DEFAULT_PLANS = [
  {
    name: "Free",
    description: "Get started with the essentials.",
    price: 0,
    currency: "USD",
    interval: "month",
    features: ["1 mock interview per month", "Basic feedback report", "Resume-based questions"],
    active: true,
    sortOrder: 0,
  },
  {
    name: "Pro",
    description: "For active job seekers.",
    price: 19,
    currency: "USD",
    interval: "month",
    features: [
      "Unlimited mock interviews",
      "Detailed feedback & scoring",
      "Job-description tailored questions",
      "Interview history",
    ],
    active: true,
    sortOrder: 1,
  },
  {
    name: "Premium",
    description: "Everything in Pro, plus coaching extras.",
    price: 39,
    currency: "USD",
    interval: "month",
    features: [
      "Everything in Pro",
      "Priority AI processing",
      "Downloadable PDF reports",
      "Early access to new features",
    ],
    active: true,
    sortOrder: 2,
  },
];

export const ListPlans = query({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    await requireSession(ctx, args.token);
    const plans = await ctx.db.query("AdminPlanTable").collect();
    return plans.sort((a, b) => a.sortOrder - b.sortOrder || a._creationTime - b._creationTime);
  },
});

// Inserts the starter plan set the first time the Subscription page is opened.
export const SeedDefaultPlans = mutation({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    await requireSession(ctx, args.token);
    const existing = await ctx.db.query("AdminPlanTable").collect();
    if (existing.length > 0) return { seeded: false };
    for (const plan of DEFAULT_PLANS) {
      await ctx.db.insert("AdminPlanTable", { ...plan, updatedAt: Date.now() });
    }
    return { seeded: true };
  },
});

export const UpsertPlan = mutation({
  args: {
    token: v.string(),
    id: v.optional(v.id("AdminPlanTable")),
    name: v.string(),
    description: v.optional(v.string()),
    price: v.number(),
    currency: v.string(),
    interval: v.string(),
    features: v.array(v.string()),
    active: v.boolean(),
    sortOrder: v.number(),
  },
  handler: async (ctx, args) => {
    await requireSession(ctx, args.token);
    const data = {
      name: args.name,
      description: args.description,
      price: args.price,
      currency: args.currency,
      interval: args.interval,
      features: args.features,
      active: args.active,
      sortOrder: args.sortOrder,
      updatedAt: Date.now(),
    };
    if (args.id) {
      await ctx.db.patch(args.id, data);
      return args.id;
    }
    return await ctx.db.insert("AdminPlanTable", data);
  },
});

export const DeletePlan = mutation({
  args: { token: v.string(), id: v.id("AdminPlanTable") },
  handler: async (ctx, args) => {
    await requireSession(ctx, args.token);
    await ctx.db.delete(args.id);
  },
});

/* --------------------------------- Settings ------------------------------ */

const DEFAULT_SETTINGS: Record<string, unknown> = {
  siteName: "AI Mock Interview",
  supportEmail: "",
  announcement: "",
  allowNewRegistrations: true,
  maintenanceMode: false,
};

export const GetSettings = query({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    await requireSession(ctx, args.token);
    const rows = await ctx.db.query("AdminSettingsTable").collect();
    const stored = Object.fromEntries(rows.map((r) => [r.key, r.value]));
    return { ...DEFAULT_SETTINGS, ...stored };
  },
});

export const SaveSettings = mutation({
  args: { token: v.string(), settings: v.any() },
  handler: async (ctx, args) => {
    await requireSession(ctx, args.token);
    const entries = Object.entries(args.settings ?? {});
    const settingChanges: AuditChange[] = [];
    for (const [key, value] of entries) {
      const rows = await ctx.db
        .query("AdminSettingsTable")
        .filter((q) => q.eq(q.field("key"), key))
        .collect();
      const before = auditValue(rows[0]?.value);
      const after = auditValue(value);
      if (before !== after) settingChanges.push({ field: key, from: before ?? null, to: after ?? null });
      if (rows[0]) {
        await ctx.db.patch(rows[0]._id, { value });
      } else {
        await ctx.db.insert("AdminSettingsTable", { key, value });
      }
    }
    if (settingChanges.length > 0) {
      await recordAudit(ctx, {
        module: "System Configuration",
        action: "General settings updated",
        summary: `Changed ${settingChanges.map((c) => c.field).join(", ")}.`,
        targetType: "settings",
        targetLabel: "General Settings",
        changes: settingChanges,
      });
    }
  },
});

/* -------------------------------- Languages ------------------------------ */

// Mirrors LANGUAGE_OPTIONS in app/(routes)/settings/languages.ts - the
// languages the app shipped with before they became admin-managed.
const DEFAULT_LANGUAGES = [
  { code: "en", label: "English", flag: "🇺🇸" },
  { code: "bn", label: "Bangla (বাংলা)", flag: "🇧🇩" },
  { code: "hi", label: "Hindi (हिन्दी)", flag: "🇮🇳" },
  { code: "es", label: "Spanish (Español)", flag: "🇪🇸" },
  { code: "fr", label: "French (Français)", flag: "🇫🇷" },
  { code: "de", label: "German (Deutsch)", flag: "🇩🇪" },
  { code: "ar", label: "Arabic (العربية)", flag: "🇸🇦" },
  { code: "zh", label: "Chinese (中文)", flag: "🇨🇳" },
];

export const ListLanguages = query({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    await requireSession(ctx, args.token);
    const rows = await ctx.db.query("AdminLanguageTable").collect();
    return rows.sort((a, b) => a.createdAt - b.createdAt);
  },
});

// Inserts the starter language set the first time the Settings page is opened.
export const SeedDefaultLanguages = mutation({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    await requireSession(ctx, args.token);
    const existing = await ctx.db.query("AdminLanguageTable").collect();
    if (existing.length > 0) return { seeded: false };
    const now = Date.now();
    for (const [i, language] of DEFAULT_LANGUAGES.entries()) {
      await ctx.db.insert("AdminLanguageTable", { ...language, createdAt: now + i });
    }
    return { seeded: true };
  },
});

export const AddLanguage = mutation({
  args: {
    token: v.string(),
    code: v.string(),
    label: v.string(),
    flag: v.string(),
    greeting: v.optional(v.string()),
    roleFallback: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireSession(ctx, args.token);
    const existing = await ctx.db
      .query("AdminLanguageTable")
      .filter((q) => q.eq(q.field("code"), args.code))
      .collect();
    if (existing.length > 0) throw new Error("Language already added");
    const languageId = await ctx.db.insert("AdminLanguageTable", {
      code: args.code,
      label: args.label,
      flag: args.flag,
      greeting: args.greeting,
      roleFallback: args.roleFallback,
      createdAt: Date.now(),
    });
    await recordAudit(ctx, {
      module: "System Configuration",
      action: "Language added",
      summary: `Added interview language ${args.label} (${args.code}).`,
      targetType: "language",
      targetId: args.code,
      targetLabel: `Language: ${args.label}`,
    });
    return languageId;
  },
});

export const UpdateLanguageGreeting = mutation({
  args: {
    token: v.string(),
    id: v.id("AdminLanguageTable"),
    greeting: v.string(),
    roleFallback: v.string(),
  },
  handler: async (ctx, args) => {
    await requireSession(ctx, args.token);
    const language = await ctx.db.get(args.id);
    await ctx.db.patch(args.id, { greeting: args.greeting, roleFallback: args.roleFallback });
    if (language && (language.greeting !== args.greeting || language.roleFallback !== args.roleFallback)) {
      await recordAudit(ctx, {
        module: "System Configuration",
        action: "Language greeting updated",
        summary: `Updated the interview greeting for ${language.label} (${language.code}).`,
        targetType: "language",
        targetId: language.code,
        targetLabel: `Language: ${language.label}`,
        changes: [
          { field: "Greeting", from: language.greeting ?? null, to: args.greeting || null },
          { field: "Role fallback", from: language.roleFallback ?? null, to: args.roleFallback || null },
        ].filter((c) => c.from !== c.to),
      });
    }
  },
});

// Internal only (not callable from the browser) - lets a greeting be set from
// the CLI, e.g. `npx convex run admin:SetLanguageGreetingByCode`, when Gemini
// isn't configured.
export const SetLanguageGreetingByCode = internalMutation({
  args: { code: v.string(), greeting: v.string(), roleFallback: v.string() },
  handler: async (ctx, args) => {
    const rows = await ctx.db
      .query("AdminLanguageTable")
      .filter((q) => q.eq(q.field("code"), args.code))
      .collect();
    if (!rows[0]) throw new Error("Language not found");
    if (!args.greeting.includes("{name}") || !args.greeting.includes("{role}")) {
      throw new Error("Greeting must include {name} and {role}");
    }
    await ctx.db.patch(rows[0]._id, { greeting: args.greeting, roleFallback: args.roleFallback });
  },
});

// English is the app-wide default/fallback language, so it can't be removed.
export const RemoveLanguage = mutation({
  args: { token: v.string(), id: v.id("AdminLanguageTable") },
  handler: async (ctx, args) => {
    await requireSession(ctx, args.token);
    const language = await ctx.db.get(args.id);
    if (!language) return;
    if (language.code === "en") throw new Error("English is the default language");
    await ctx.db.delete(args.id);
    await recordAudit(ctx, {
      module: "System Configuration",
      action: "Language removed",
      summary: `Removed interview language ${language.label} (${language.code}).`,
      targetType: "language",
      targetId: language.code,
      targetLabel: `Language: ${language.label}`,
    });
  },
});

/* ----------------------------- Interview Modes --------------------------- */

// Mirrors INTERVIEW_MODES in app/(routes)/_components/InterviewOptions.tsx.
const DEFAULT_INTERVIEW_MODES = [
  { value: "hr", label: "HR Interview" },
  { value: "technical", label: "Technical" },
  { value: "behavioral", label: "Behavioral (STAR-based)" },
  { value: "managerial", label: "Managerial (Leadership & Management)" },
  { value: "system-design", label: "System Design" },
  { value: "coding", label: "Coding" },
  { value: "case-study", label: "Case Study (Business Scenarios)" },
  { value: "project-management", label: "Project Management" },
  { value: "graduate-fresher", label: "Graduate/Fresher" },
  { value: "executive", label: "Executive" },
  { value: "stress", label: "Stress Interview" },
  { value: "rapid-fire", label: "Rapid Fire" },
];

export const SeedDefaultInterviewModes = mutation({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    await requireSession(ctx, args.token);
    const existing = await ctx.db.query("InterviewModeTable").collect();
    if (existing.length > 0) return { seeded: false };
    const now = Date.now();
    for (const [i, mode] of DEFAULT_INTERVIEW_MODES.entries()) {
      await ctx.db.insert("InterviewModeTable", { ...mode, sortOrder: i, createdAt: now });
    }
    return { seeded: true };
  },
});

export const AddInterviewMode = mutation({
  args: { token: v.string(), value: v.string(), label: v.string() },
  handler: async (ctx, args) => {
    await requireSession(ctx, args.token);
    const modes = await ctx.db.query("InterviewModeTable").collect();
    if (modes.some((m) => m.value === args.value)) {
      throw new Error("Interview mode already exists");
    }
    const sortOrder = modes.reduce((max, m) => Math.max(max, m.sortOrder), -1) + 1;
    const modeId = await ctx.db.insert("InterviewModeTable", {
      value: args.value,
      label: args.label,
      sortOrder,
      createdAt: Date.now(),
    });
    await recordAudit(ctx, {
      module: "System Configuration",
      action: "Interview mode added",
      summary: `Added interview mode ${args.label} (${args.value}).`,
      targetType: "interview_mode",
      targetId: args.value,
      targetLabel: `Interview mode: ${args.label}`,
    });
    return modeId;
  },
});

export const RemoveInterviewMode = mutation({
  args: { token: v.string(), id: v.id("InterviewModeTable") },
  handler: async (ctx, args) => {
    await requireSession(ctx, args.token);
    const mode = await ctx.db.get(args.id);
    await ctx.db.delete(args.id);
    if (mode) {
      await recordAudit(ctx, {
        module: "System Configuration",
        action: "Interview mode removed",
        summary: `Removed interview mode ${mode.label} (${mode.value}).`,
        targetType: "interview_mode",
        targetId: mode.value,
        targetLabel: `Interview mode: ${mode.label}`,
      });
    }
  },
});
