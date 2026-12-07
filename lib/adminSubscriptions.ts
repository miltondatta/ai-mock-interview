import { clerkClient } from "@clerk/nextjs/server";
import type { User } from "@clerk/nextjs/server";
import { api } from "@/convex/_generated/api";
import { getConvexClient } from "@/lib/adminAuth";

// Subscription Management (M8) - server side.
//
// Clerk Billing is the only subscription provider. Its Backend API has no
// "list subscriptions" endpoint, so the directory is built by enumerating
// Clerk users and reading each user's billing subscription
// (billing.getUserBillingSubscription). Nothing is copied into Convex; a
// short-lived in-memory snapshot avoids re-reading Clerk on every request.
// Enterprise contracts (convex/billing.ts) are added as organization rows -
// they are commercial agreements, not Clerk subscriptions.

export type SubscriptionStatus = "Active" | "Trial" | "Past Due" | "Canceling" | "Pending" | "Expired" | "Cancelled";
export type SubscriptionTab = "Active" | "Pending" | "Expired" | "Cancelled";

export type SubscriptionRow = {
  id: string; // Clerk user id, or "contract:<id>"
  kind: "clerk" | "contract";
  subscriber: string;
  email: string | null;
  subscriberType: "Individual" | "Organization";
  organizations: string[];
  plan: string;
  planKey: string | null;
  isDefaultPlan: boolean;
  status: SubscriptionStatus;
  tab: SubscriptionTab;
  billingCycle: string;
  amount: string | null; // formatted; null when not permitted or not applicable
  startDate: number | null;
  renewalDate: number | null; // next payment / period end / contract term end
  expiresAt: number | null; // access end for canceling, ended or expired items
  paymentStatus: string;
  providerId: string | null; // Clerk subscription item id
  contractId: string | null;
};

type Money = { amount: number; amountFormatted: string; currency: string; currencySymbol: string } | null | undefined;

type ClerkItem = {
  id: string;
  status: string;
  planPeriod: "month" | "annual";
  periodStart: number;
  periodEnd: number | null;
  amount?: Money;
  plan: { name: string; slug: string; isDefault: boolean } | null;
  createdAt: number;
  updatedAt: number;
  canceledAt: number | null;
  pastDueAt: number | null;
  endedAt: number | null;
  isFreeTrial?: boolean;
};

type ClerkSub = {
  id: string;
  status: string;
  createdAt: number;
  activeAt: number | null;
  pastDueAt: number | null;
  nextPayment: { amount: Money; date: number } | null;
  subscriptionItems: ClerkItem[];
};

type ScannedUser = { user: { id: string; name: string; email: string | null }; sub: ClerkSub | null };

const MAX_SCAN = 1000; // users read per snapshot (Clerk API rate limits)
const SNAPSHOT_TTL_MS = 5 * 60 * 1000;
type Snapshot = { at: number; users: ScannedUser[]; totalUsers: number | null; failed: number };
let snapshot: Snapshot | null = null;
let inflight: Promise<Snapshot> | null = null;

const money = (m: Money) => (m ? `${m.currencySymbol}${m.amountFormatted}` : null);

function userLabel(u: User) {
  const email = u.primaryEmailAddress?.emailAddress ?? u.emailAddresses[0]?.emailAddress ?? null;
  const name = [u.firstName, u.lastName].filter(Boolean).join(" ").trim();
  return { id: u.id, name: name || u.username || email || u.id, email };
}

async function readSubscription(userId: string): Promise<ClerkSub | null | "failed"> {
  const client = await clerkClient();
  try {
    return (await client.billing.getUserBillingSubscription(userId)) as unknown as ClerkSub;
  } catch (e) {
    const status = (e as { status?: number })?.status;
    if (status === 404) return null; // no billing subscription for this user
    return "failed";
  }
}

async function scan(): Promise<Snapshot> {
  const client = await clerkClient();
  const users: User[] = [];
  for (let offset = 0; offset < MAX_SCAN; offset += 500) {
    const page = await client.users.getUserList({ limit: Math.min(500, MAX_SCAN - offset), offset, orderBy: "-created_at" });
    users.push(...page.data);
    if (page.data.length < 500) break;
  }
  let totalUsers: number | null = null;
  try {
    totalUsers = await client.users.getCount();
  } catch {
    totalUsers = null;
  }
  const out: ScannedUser[] = [];
  let failed = 0;
  const queue = [...users];
  await Promise.all(
    Array.from({ length: Math.min(5, queue.length) }, async () => {
      while (queue.length > 0) {
        const u = queue.shift()!;
        const sub = await readSubscription(u.id);
        if (sub === "failed") failed++;
        else out.push({ user: userLabel(u), sub });
      }
    })
  );
  return { at: Date.now(), users: out, totalUsers, failed };
}

async function getSnapshot(fresh: boolean) {
  if (!fresh && snapshot && Date.now() - snapshot.at < SNAPSHOT_TTL_MS) return snapshot;
  if (!inflight) {
    inflight = scan()
      .then((s) => {
        snapshot = s;
        return s;
      })
      .finally(() => {
        inflight = null;
      });
  }
  return inflight;
}

// Re-reads one user after an admin action so the snapshot isn't stale.
export async function refreshSubscriber(clerkUserId: string) {
  if (!snapshot) return;
  const sub = await readSubscription(clerkUserId);
  if (sub === "failed") return;
  const i = snapshot.users.findIndex((u) => u.user.id === clerkUserId);
  if (i >= 0) snapshot.users[i] = { ...snapshot.users[i], sub };
}

/* ------------------------------ Classification ----------------------------- */

// The item that represents the subscriber's subscription now.
export function currentItem(sub: ClerkSub | null): ClerkItem | null {
  const items = sub?.subscriptionItems ?? [];
  return (
    items.find((i) => i.status === "active" && !i.plan?.isDefault) ??
    items.find((i) => i.status === "past_due") ??
    items.find((i) => i.status === "active") ??
    items.find((i) => i.status === "upcoming") ??
    [...items].sort((a, b) => (b.endedAt ?? b.updatedAt) - (a.endedAt ?? a.updatedAt))[0] ??
    null
  );
}

export function classify(item: ClerkItem): { status: SubscriptionStatus; tab: SubscriptionTab } {
  if (item.status === "past_due") return { status: "Past Due", tab: "Active" };
  if (item.status === "active") {
    if (item.isFreeTrial) return { status: "Trial", tab: "Active" };
    if (item.canceledAt) return { status: "Canceling", tab: "Active" };
    return { status: "Active", tab: "Active" };
  }
  if (item.status === "upcoming") return { status: "Pending", tab: "Pending" };
  return item.canceledAt ? { status: "Cancelled", tab: "Cancelled" } : { status: "Expired", tab: "Expired" };
}

function isPaid(item: ClerkItem) {
  return !item.plan?.isDefault && (item.amount?.amount ?? 0) > 0;
}

function paymentStatus(item: ClerkItem, status: SubscriptionStatus) {
  if (!isPaid(item)) return "No payment required";
  if (status === "Past Due") return "Overdue";
  if (status === "Trial") return "Free trial";
  if (status === "Pending") return "Starts at next period";
  if (status === "Expired" || status === "Cancelled") return "Ended";
  return "Current";
}

function clerkRow(s: ScannedUser, orgsByEmail: Map<string, string[]>, showAmounts: boolean): SubscriptionRow | null {
  const item = currentItem(s.sub);
  if (!item) return null;
  const { status, tab } = classify(item);
  const paid = isPaid(item);
  const ended = item.status === "ended";
  return {
    id: s.user.id,
    kind: "clerk",
    subscriber: s.user.name,
    email: s.user.email,
    subscriberType: "Individual",
    organizations: (s.user.email && orgsByEmail.get(s.user.email.toLowerCase())) || [],
    plan: item.plan?.name ?? "Unknown plan",
    planKey: item.plan?.slug ?? null,
    isDefaultPlan: !!item.plan?.isDefault,
    status,
    tab,
    billingCycle: !paid ? "Free" : item.planPeriod === "annual" ? "Annual" : "Monthly",
    amount: showAmounts && paid ? money(item.amount) : null,
    startDate: item.createdAt ?? item.periodStart ?? null,
    renewalDate:
      ended || status === "Canceling" ? null : (s.sub?.nextPayment?.date ?? item.periodEnd ?? null),
    expiresAt: ended ? item.endedAt ?? item.periodEnd : status === "Canceling" ? item.periodEnd : null,
    paymentStatus: paymentStatus(item, status),
    providerId: item.id,
    contractId: null,
  };
}

type ContractView = {
  _id: string;
  contractNumber: string;
  organizationName: string;
  name: string;
  status: string;
  planKey: string | null;
  planName: string | null;
  termStart: number;
  termEnd: number;
  billingFrequency: string | null;
  contractValueMinor: number | null;
  currency: string | null;
  valuePeriod: string | null;
  endedAt: number | null;
};

export function formatContractValue(c: Pick<ContractView, "contractValueMinor" | "currency" | "valuePeriod">) {
  if (c.contractValueMinor === null || c.contractValueMinor === undefined) return null;
  const v = new Intl.NumberFormat("en-US", { style: "currency", currency: c.currency || "USD" }).format(c.contractValueMinor / 100);
  return c.valuePeriod === "Total contract" ? `${v} total` : `${v}/year`;
}

function contractRow(c: ContractView, showAmounts: boolean): SubscriptionRow {
  const map: Record<string, { status: SubscriptionStatus; tab: SubscriptionTab }> = {
    Active: { status: "Active", tab: "Active" },
    Pending: { status: "Pending", tab: "Pending" },
    Expired: { status: "Expired", tab: "Expired" },
    Terminated: { status: "Cancelled", tab: "Cancelled" },
  };
  const s = map[c.status] ?? map.Pending;
  return {
    id: `contract:${c._id}`,
    kind: "contract",
    subscriber: c.organizationName,
    email: null,
    subscriberType: "Organization",
    organizations: [c.organizationName],
    plan: c.planName ?? c.planKey ?? "No plan linked",
    planKey: c.planKey,
    isDefaultPlan: false,
    status: s.status,
    tab: s.tab,
    billingCycle: c.billingFrequency ?? "Custom",
    amount: showAmounts ? formatContractValue(c) ?? "Custom contract" : null,
    startDate: c.termStart,
    renewalDate: c.status === "Active" || c.status === "Pending" ? c.termEnd : null,
    expiresAt: c.status === "Expired" || c.status === "Terminated" ? c.endedAt ?? c.termEnd : null,
    paymentStatus: "Not tracked in VivaLoops",
    providerId: c.contractNumber,
    contractId: c._id,
  };
}

/* --------------------------------- Overview -------------------------------- */

export async function loadSubscriptionOverview(token: string, { fresh = false } = {}) {
  const convex = getConvexClient();
  const access = await convex.query(api.billing.AdminGetBillingAccess, { token });
  if (!access.canViewSubscriptions) {
    throw Object.assign(new Error("forbidden"), { data: { code: "FORBIDDEN", message: "You don't have permission to view subscriptions." } });
  }
  const [context, snap, contracts] = await Promise.all([
    convex.query(api.billing.AdminGetSubscriberContext, { token }),
    getSnapshot(fresh),
    access.canViewContracts ? convex.query(api.billing.AdminListContracts, { token }) : Promise.resolve(null),
  ]);
  const orgsByEmail = new Map<string, string[]>();
  for (const m of context) orgsByEmail.set(m.email, [...(orgsByEmail.get(m.email) ?? []), m.organizationName]);

  const showAmounts = access.canViewBilling;
  const rows: SubscriptionRow[] = [];
  for (const s of snap.users) {
    const r = clerkRow(s, orgsByEmail, showAmounts);
    if (r) rows.push(r);
  }
  const clerkRows = rows.length;
  if (contracts) for (const c of contracts.contracts as ContractView[]) rows.push(contractRow(c, showAmounts));

  // Complete = every Clerk user was read (no failures, not capped).
  const complete = snap.failed === 0 && (snap.totalUsers === null ? snap.users.length < MAX_SCAN : snap.users.length >= snap.totalUsers);

  // Metrics from authoritative Clerk items only.
  const count = (st: SubscriptionStatus) => rows.filter((r) => r.status === st).length;
  const byPlan = new Map<string, number>();
  for (const r of rows) if (r.tab === "Active") byPlan.set(r.plan, (byPlan.get(r.plan) ?? 0) + 1);
  const now = Date.now();
  const in30 = now + 30 * 24 * 60 * 60 * 1000;

  let mrr: { value: string; currency: string } | null = null;
  let mrrUnavailableReason: string | null = null;
  if (!showAmounts) mrrUnavailableReason = "Requires the billing.view permission.";
  else if (!complete) mrrUnavailableReason = "Not every subscription could be read from Clerk, so revenue can't be totalled reliably.";
  else {
    const charging = snap.users
      .map((s) => currentItem(s.sub))
      .filter((i): i is ClerkItem => !!i && isPaid(i) && (i.status === "active" || i.status === "past_due") && !i.isFreeTrial && !i.canceledAt);
    const currencies = new Set(charging.map((i) => i.amount?.currency));
    if (currencies.size > 1) mrrUnavailableReason = "Subscriptions use more than one currency.";
    else {
      const minor = charging.reduce((sum, i) => sum + ((i.amount?.amount ?? 0) / (i.planPeriod === "annual" ? 12 : 1)), 0);
      const currency = (charging[0]?.amount?.currency ?? "USD").toUpperCase();
      mrr = { value: (minor / 100).toFixed(2), currency };
    }
  }
  const fmt = (v: number, currency: string) => new Intl.NumberFormat("en-US", { style: "currency", currency }).format(v);

  const clerkRenewals = rows.filter(
    (r) => r.kind === "clerk" && (r.status === "Active" || r.status === "Trial") && !r.isDefaultPlan && r.renewalDate && r.renewalDate >= now && r.renewalDate <= in30
  ).length;
  const contractRenewals = rows.filter((r) => r.kind === "contract" && r.status === "Active" && r.renewalDate && r.renewalDate >= now && r.renewalDate <= in30).length;

  return {
    access,
    rows,
    coverage: {
      scannedUsers: snap.users.length + snap.failed,
      totalUsers: snap.totalUsers,
      failed: snap.failed,
      complete,
      snapshotAt: snap.at,
      clerkSubscriptions: clerkRows,
      contracts: contracts ? (contracts.contracts as ContractView[]).length : null,
    },
    metrics: {
      total: rows.length,
      active: count("Active") + count("Canceling"),
      trial: count("Trial"),
      pending: count("Pending"),
      pastDue: count("Past Due"),
      expired: count("Expired"),
      cancelled: count("Cancelled"),
      suspended: null as number | null, // Clerk Billing has no suspended state
      upcomingRenewals: clerkRenewals + contractRenewals,
      mrr: mrr ? fmt(Number(mrr.value), mrr.currency) : null,
      arr: mrr ? fmt(Number(mrr.value) * 12, mrr.currency) : null,
      mrrUnavailableReason,
      distribution: [...byPlan.entries()].map(([plan, n]) => ({ plan, count: n })).sort((a, b) => b.count - a.count),
    },
  };
}

/* ---------------------------------- Detail --------------------------------- */

export async function loadClerkSubscriptionDetail(clerkUserId: string) {
  const client = await clerkClient();
  const user = await client.users.getUser(clerkUserId);
  const sub = await readSubscription(clerkUserId);
  if (sub === "failed") throw new Error("Clerk subscription couldn't be read.");
  return { user: userLabel(user), sub };
}

// Subscription history from Clerk's own items (oldest first).
export function clerkHistory(sub: ClerkSub | null) {
  const events: { date: number; event: string }[] = [];
  for (const i of sub?.subscriptionItems ?? []) {
    const name = i.plan?.name ?? "Plan";
    const cycle = i.planPeriod === "annual" ? "Annual" : "Monthly";
    events.push({ date: i.createdAt, event: `${name}${i.plan?.isDefault ? "" : ` (${cycle})`}${i.isFreeTrial ? " – free trial" : ""} started` });
    if (i.pastDueAt) events.push({ date: i.pastDueAt, event: `${name}: payment past due` });
    if (i.canceledAt) events.push({ date: i.canceledAt, event: `${name}: cancelled` });
    if (i.endedAt) events.push({ date: i.endedAt, event: `${name}: ended` });
    if (i.status === "upcoming") events.push({ date: i.periodStart, event: `${name}: scheduled to start` });
  }
  return events.sort((a, b) => a.date - b.date);
}

// Current Clerk plan per user email, from the same snapshot (M9 Usage
// Analytics plan filter / distribution). Users with no current item are
// reported as "No plan". `complete` is false when the scan didn't cover every
// Clerk user or some reads failed.
export async function loadUserPlans() {
  const snap = await getSnapshot(false);
  const byEmail = new Map<string, string>();
  for (const { user, sub } of snap.users) {
    if (!user.email) continue;
    const item = currentItem(sub);
    const live = item && (item.status === "active" || item.status === "past_due");
    byEmail.set(user.email.toLowerCase(), live && item.plan ? item.plan.name : "No plan");
  }
  return {
    byEmail,
    snapshotAt: snap.at,
    complete: snap.failed === 0 && (snap.totalUsers === null ? snap.users.length < MAX_SCAN : snap.users.length >= snap.totalUsers),
  };
}

export { MAX_SCAN };
