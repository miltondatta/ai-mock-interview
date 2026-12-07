import { clerkClient } from "@clerk/nextjs/server";
import type { User } from "@clerk/nextjs/server";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { getConvexClient } from "@/lib/adminAuth";

// Server-side helpers for the admin User Management screens (M2).
//
// Identity lives in Clerk (name, email, avatar, sign-in, ban status, sessions,
// Clerk Billing subscription). Application data lives in Convex (UserTable,
// matched to Clerk by email - the same link users.CreateNewUser uses - plus
// UserProfileTable.phone and per-user activity). Nothing here creates a second
// identity store; every call is made from admin-authenticated API routes or
// server components only.

export type AdminUserStatus = "Active" | "Suspended" | "Pending" | "No sign-in account";

export type AdminUserRow = {
  id: string; // route id: Clerk user id when one exists, otherwise the Convex id
  clerkId: string | null;
  convexId: string | null;
  fullName: string;
  email: string;
  imageUrl: string;
  // No role model yet (RBAC: M6): every account is a candidate account.
  // Organization / department come from organization membership (M4).
  userType: "Individual" | "Organization";
  organization: string | null;
  department: string | null;
  role: "Candidate";
  status: AdminUserStatus;
  registeredAt: number;
  lastLoginAt: number | null;
  interviews: number;
};

export function clerkErrorMessage(e: unknown, fallback: string) {
  const errors = (e as { errors?: { longMessage?: string; message?: string }[] })?.errors;
  if (Array.isArray(errors) && errors.length > 0) {
    return errors[0].longMessage || errors[0].message || fallback;
  }
  return fallback;
}

export function primaryEmail(user: User) {
  const primary = user.emailAddresses.find((e) => e.id === user.primaryEmailAddressId);
  return (primary ?? user.emailAddresses[0])?.emailAddress ?? "";
}

export function clerkFullName(user: User) {
  return [user.firstName, user.lastName].filter(Boolean).join(" ").trim();
}

export function clerkStatus(user: User): AdminUserStatus {
  if (user.banned) return "Suspended";
  // Created (e.g. by an admin) but never signed in yet.
  if (user.lastSignInAt === null) return "Pending";
  return "Active";
}

export function splitName(fullName: string) {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  return { firstName: parts[0] ?? "", lastName: parts.slice(1).join(" ") };
}

export type AdminUserMembership = {
  userId: string;
  organizationId: string;
  organizationName: string | null;
  organizationCode: string | null;
  organizationStatus: string | null;
  departmentName: string | null;
  teamName: string | null;
  joinedAt: number;
};

// Organization memberships (M4). Fails soft so the user screens keep working
// even if organization data can't be loaded.
async function getMembershipSummaries(token: string): Promise<AdminUserMembership[]> {
  try {
    return await getConvexClient().query(api.adminOrganizations.AdminListMembershipSummaries, { token });
  } catch {
    return [];
  }
}

export function isClerkUserId(id: string) {
  return id.startsWith("user_");
}

export async function listAllClerkUsers() {
  const client = await clerkClient();
  const users: User[] = [];
  const limit = 500;
  for (let offset = 0; offset < 100_000; offset += limit) {
    const page = await client.users.getUserList({ limit, offset, orderBy: "-created_at" });
    users.push(...page.data);
    if (page.data.length < limit) break;
  }
  return users;
}

export async function findClerkUserByEmail(email: string) {
  const client = await clerkClient();
  const res = await client.users.getUserList({ emailAddress: [email.trim()], limit: 1 });
  return res.data[0] ?? null;
}

// Merged directory: every Convex user row plus any Clerk account that has no
// Convex row yet (e.g. created by an admin, never signed in to the app).
export async function getAdminUserDirectory(token: string): Promise<AdminUserRow[]> {
  const [convexUsers, clerkUsers, memberships] = await Promise.all([
    getConvexClient().query(api.admin.ListUsers, { token }),
    listAllClerkUsers(),
    getMembershipSummaries(token),
  ]);
  const membershipByUser = new Map(memberships.map((m) => [m.userId as string, m]));

  const clerkByEmail = new Map<string, User>();
  for (const u of clerkUsers) {
    for (const e of u.emailAddresses) clerkByEmail.set(e.emailAddress.trim().toLowerCase(), u);
  }

  const seenClerk = new Set<string>();
  const rows: AdminUserRow[] = convexUsers.map((cu) => {
    const clerk = clerkByEmail.get(cu.email.trim().toLowerCase()) ?? null;
    if (clerk) seenClerk.add(clerk.id);
    const membership = membershipByUser.get(cu._id);
    return {
      id: clerk?.id ?? cu._id,
      clerkId: clerk?.id ?? null,
      convexId: cu._id,
      fullName: cu.name || (clerk ? clerkFullName(clerk) : ""),
      email: cu.email,
      imageUrl: cu.imageUrl || clerk?.imageUrl || "",
      userType: membership ? "Organization" : "Individual",
      organization: membership?.organizationName ?? null,
      department: membership?.departmentName ?? null,
      role: "Candidate",
      status: clerk ? clerkStatus(clerk) : "No sign-in account",
      registeredAt: clerk?.createdAt ?? cu.joinedAt,
      lastLoginAt: clerk?.lastSignInAt ?? null,
      interviews: cu.interviewCount,
    };
  });

  for (const clerk of clerkUsers) {
    if (seenClerk.has(clerk.id)) continue;
    rows.push({
      id: clerk.id,
      clerkId: clerk.id,
      convexId: null,
      fullName: clerkFullName(clerk),
      email: primaryEmail(clerk),
      imageUrl: clerk.imageUrl,
      userType: "Individual",
      organization: null,
      department: null,
      role: "Candidate",
      status: clerkStatus(clerk),
      registeredAt: clerk.createdAt,
      lastLoginAt: clerk.lastSignInAt,
      interviews: 0,
    });
  }

  return rows.sort((a, b) => b.registeredAt - a.registeredAt);
}

/* ------------------------------ Subscriptions ------------------------------ */

export type AdminSubscriptionInfo = {
  plan: string | null;
  status: string | null;
  billingCycle: "Monthly" | "Annual" | null;
  renewalAt: number | null;
  amount: string | null;
};

const PLAN_CACHE_TTL_MS = 5 * 60 * 1000;
const planCache = new Map<string, { at: number; info: AdminSubscriptionInfo | null }>();

// Reads the user's Clerk Billing subscription (the existing subscription
// source used by /upgrade). Returns null when it can't be read.
export async function getClerkSubscription(clerkId: string, { fresh = false } = {}) {
  const cached = planCache.get(clerkId);
  if (!fresh && cached && Date.now() - cached.at < PLAN_CACHE_TTL_MS) return cached.info;

  let info: AdminSubscriptionInfo | null = null;
  try {
    const client = await clerkClient();
    const sub = await client.billing.getUserBillingSubscription(clerkId);
    const item =
      sub.subscriptionItems.find((i) => i.status === "active") ??
      sub.subscriptionItems.find((i) => i.status === "upcoming") ??
      sub.subscriptionItems[0];
    const amount = item?.amount ?? sub.nextPayment?.amount;
    info = {
      plan: item?.plan?.name ?? null,
      status: (item?.status ?? sub.status) ? String(item?.status ?? sub.status) : null,
      billingCycle: item ? (item.planPeriod === "annual" ? "Annual" : "Monthly") : null,
      renewalAt: sub.nextPayment?.date ?? item?.periodEnd ?? null,
      amount: amount && amount.amount > 0 ? `${amount.currencySymbol}${amount.amountFormatted}` : null,
    };
  } catch {
    info = null;
  }
  planCache.set(clerkId, { at: Date.now(), info });
  return info;
}

// Plans for many users with limited concurrency (Clerk API rate limits).
export async function getPlansForUsers(clerkIds: string[]) {
  const result: Record<string, string | null> = {};
  const queue = [...new Set(clerkIds)];
  const workers = Array.from({ length: Math.min(5, queue.length) }, async () => {
    while (queue.length > 0) {
      const id = queue.shift()!;
      const info = await getClerkSubscription(id);
      result[id] = info?.plan ?? null;
    }
  });
  await Promise.all(workers);
  return result;
}

/* ------------------------------- Resolution -------------------------------- */

export type ResolvedAdminUser = {
  clerk: User | null;
  convexId: Id<"UserTable"> | null;
  email: string;
};

// Resolves a route id (Clerk id or Convex id) to both records.
export async function resolveAdminUser(id: string, token: string): Promise<ResolvedAdminUser | null> {
  const convex = getConvexClient();
  if (isClerkUserId(id)) {
    const client = await clerkClient();
    let clerk: User;
    try {
      clerk = await client.users.getUser(id);
    } catch {
      return null;
    }
    const email = primaryEmail(clerk);
    const row = email ? await convex.query(api.admin.AdminFindUserByEmail, { token, email }) : null;
    return { clerk, convexId: (row?._id as Id<"UserTable">) ?? null, email };
  }

  let detail;
  try {
    detail = await convex.query(api.admin.AdminFindUserById, { token, userId: id as Id<"UserTable"> });
  } catch {
    return null;
  }
  if (!detail) return null;
  const clerk = await findClerkUserByEmail(detail.email).catch(() => null);
  return { clerk, convexId: detail._id, email: detail.email };
}

/* ---------------------------------- Detail --------------------------------- */

export type AdminUserSession = {
  id: string;
  status: string;
  device: string;
  location: string;
  isMobile: boolean;
  lastActiveAt: number;
  createdAt: number;
};

export type AdminUserDetail = {
  id: string;
  clerkId: string | null;
  convexId: string | null;
  fullName: string;
  email: string;
  imageUrl: string;
  phone: string | null;
  status: AdminUserStatus;
  registeredAt: number;
  lastLoginAt: number | null;
  lastActiveAt: number | null;
  security: {
    passwordEnabled: boolean;
    twoFactorEnabled: boolean;
    signInMethods: string[];
    locked: boolean;
  } | null;
  sessions: AdminUserSession[];
  subscription: AdminSubscriptionInfo | null;
  usage: {
    interviewSessions: number;
    completedInterviews: number;
    resumeUploads: number;
    studyPlans: number;
    studyRooms: number;
    studyRoomSessions: number;
    weeklyInterviews: { start: number; value: number }[];
  } | null;
  activity: { id: string; text: string; at: number }[];
  organization: AdminUserMembership | null;
};

const PROVIDER_LABELS: Record<string, string> = {
  oauth_google: "Google",
  google: "Google",
  oauth_github: "GitHub",
  github: "GitHub",
  oauth_apple: "Apple",
  oauth_microsoft: "Microsoft",
  oauth_linkedin_oidc: "LinkedIn",
};

async function getUserSessions(clerkId: string): Promise<AdminUserSession[]> {
  try {
    const client = await clerkClient();
    const res = await client.sessions.getSessionList({ userId: clerkId, limit: 20 });
    return res.data
      .map((s) => {
        const a = s.latestActivity;
        const device =
          [a?.browserName, a?.deviceType].filter(Boolean).join(" on ") || (a?.isMobile ? "Mobile device" : "Unknown device");
        const location = [a?.city, a?.country].filter(Boolean).join(", ") || "Unknown location";
        return {
          id: s.id,
          status: s.status,
          device,
          location,
          isMobile: Boolean(a?.isMobile),
          lastActiveAt: s.lastActiveAt,
          createdAt: s.createdAt,
        };
      })
      .sort((x, y) => y.lastActiveAt - x.lastActiveAt);
  } catch {
    return [];
  }
}

export async function getAdminUserDetail(id: string, token: string): Promise<AdminUserDetail | null> {
  const resolved = await resolveAdminUser(id, token);
  if (!resolved) return null;
  const { clerk, convexId } = resolved;

  const [convexDetail, sessions, subscription, memberships] = await Promise.all([
    convexId ? getConvexClient().query(api.admin.AdminGetUserDetail, { token, userId: convexId }) : null,
    clerk ? getUserSessions(clerk.id) : Promise.resolve([]),
    clerk ? getClerkSubscription(clerk.id, { fresh: true }) : Promise.resolve(null),
    convexId ? getMembershipSummaries(token) : Promise.resolve([]),
  ]);
  const organization = memberships.find((m) => m.userId === convexId) ?? null;

  const registeredAt = clerk?.createdAt ?? convexDetail?.joinedAt ?? Date.now();

  // Activity timeline built only from records that already exist.
  const activity: AdminUserDetail["activity"] = [];
  activity.push({ id: "created", text: "Account created", at: registeredAt });
  if (clerk?.lastSignInAt) activity.push({ id: "signin", text: "Signed in", at: clerk.lastSignInAt });
  if (convexDetail?.profileUpdatedAt) {
    activity.push({ id: "profile", text: "Profile updated", at: convexDetail.profileUpdatedAt });
  }
  convexDetail?.recentInterviews.forEach((i, n) =>
    activity.push({
      id: `int-${n}`,
      text:
        i.status === "completed"
          ? `Completed a mock interview: ${i.title}`
          : `Started a mock interview: ${i.title}`,
      at: i.at,
    })
  );
  convexDetail?.recentResumes.forEach((r, n) =>
    activity.push({ id: `res-${n}`, text: `Uploaded a resume: ${r.fileName}`, at: r.at })
  );
  convexDetail?.recentStudyPlans.forEach((p, n) =>
    activity.push({ id: `plan-${n}`, text: `Created a study plan: ${p.title}`, at: p.at })
  );
  convexDetail?.recentStudyRoomSessions.forEach((s, n) =>
    activity.push({
      id: `room-${n}`,
      text: s.status === "completed" ? "Completed a Study Room session" : "Started a Study Room session",
      at: s.at,
    })
  );
  activity.sort((a, b) => b.at - a.at);

  const signInMethods: string[] = [];
  if (clerk) {
    if (clerk.passwordEnabled) signInMethods.push("Email & password");
    for (const ext of clerk.externalAccounts) {
      const label = PROVIDER_LABELS[ext.provider] ?? ext.provider.replace(/^oauth_/, "");
      if (!signInMethods.includes(label)) signInMethods.push(label);
    }
    if (signInMethods.length === 0 && clerk.emailAddresses.length > 0) signInMethods.push("Email code / link");
  }

  return {
    id: clerk?.id ?? convexId ?? id,
    clerkId: clerk?.id ?? null,
    convexId: convexId ?? null,
    fullName: convexDetail?.name || (clerk ? clerkFullName(clerk) : ""),
    email: convexDetail?.email ?? resolved.email,
    imageUrl: convexDetail?.imageUrl || clerk?.imageUrl || "",
    phone: convexDetail?.phone ?? null,
    status: clerk ? clerkStatus(clerk) : "No sign-in account",
    registeredAt,
    lastLoginAt: clerk?.lastSignInAt ?? null,
    lastActiveAt: clerk?.lastActiveAt ?? null,
    security: clerk
      ? {
          passwordEnabled: clerk.passwordEnabled,
          twoFactorEnabled: clerk.twoFactorEnabled,
          signInMethods,
          locked: clerk.locked,
        }
      : null,
    sessions,
    subscription,
    usage: convexDetail?.usage ?? null,
    activity: activity.slice(0, 15),
    organization,
  };
}
