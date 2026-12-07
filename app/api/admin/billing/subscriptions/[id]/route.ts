import { NextRequest, NextResponse } from "next/server";
import { clerkClient } from "@clerk/nextjs/server";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { ENTITLEMENT_FEATURES, describeEntitlement } from "@/convex/entitlementCatalog";
import { getAdminSession, getConvexClient } from "@/lib/adminAuth";
import { readString } from "@/lib/adminRbac";
import { planErrorResponse } from "@/lib/adminPlans";
import { classify, clerkHistory, currentItem, loadClerkSubscriptionDetail, refreshSubscriber } from "@/lib/adminSubscriptions";
import { invalidateUserEntitlements, resolveUserEntitlements } from "@/lib/entitlements";

export const dynamic = "force-dynamic";

const CLERK_USER_RE = /^user_[A-Za-z0-9]+$/;

async function clerkUserIdFrom(params: Promise<{ id: string }>) {
  const { id } = await params;
  return CLERK_USER_RE.test(id) ? id : null;
}

// GET /api/admin/billing/subscriptions/:clerkUserId - subscription details:
// current Clerk item, Clerk item history, admin actions, organization/seat
// context and effective entitlements (M7 resolver).
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const clerkUserId = await clerkUserIdFrom(params);
  if (!clerkUserId) return NextResponse.json({ error: "Subscription not found." }, { status: 404 });
  const convex = getConvexClient();
  try {
    const access = await convex.query(api.billing.AdminGetBillingAccess, { token: session.token });
    if (!access.canViewSubscriptions) return NextResponse.json({ error: "You don't have permission to view subscriptions." }, { status: 403 });

    let detail;
    try {
      detail = await loadClerkSubscriptionDetail(clerkUserId);
    } catch (e) {
      const status = (e as { status?: number })?.status;
      if (status === 404) return NextResponse.json({ error: "Subscriber not found in Clerk." }, { status: 404 });
      return NextResponse.json({ error: "Clerk Billing couldn't be reached. Please try again." }, { status: 502 });
    }
    const { user, sub } = detail;
    const item = currentItem(sub);
    const cls = item ? classify(item) : null;
    const paid = !!item && !item.plan?.isDefault && (item.amount?.amount ?? 0) > 0;

    const [log, context, appUser] = await Promise.all([
      convex.query(api.billing.AdminListSubscriptionLog, { token: session.token, clerkUserId }),
      convex.query(api.billing.AdminGetSubscriberContext, { token: session.token }),
      user.email ? convex.query(api.admin.AdminFindUserByEmail, { token: session.token, email: user.email }) : Promise.resolve(null),
    ]);
    const memberships = context.filter((m) => user.email && m.email === user.email.toLowerCase());

    // Effective entitlements from the centralized M7 resolver (fresh read).
    invalidateUserEntitlements(clerkUserId);
    const ent = await resolveUserEntitlements(convex, clerkUserId, (appUser?._id as Id<"UserTable"> | undefined) ?? undefined);
    const entitlements = ENTITLEMENT_FEATURES.map((f) => ({
      feature: f.name,
      value: ent.configured ? describeEntitlement(f, ent.values.get(f.id)) : "No restriction",
    }));

    const money = (m: { amountFormatted: string; currencySymbol: string } | null | undefined) => (m ? `${m.currencySymbol}${m.amountFormatted}` : null);
    const cancellable = !!item && paid && (item.status === "active" || item.status === "past_due");

    return NextResponse.json({
      subscriber: { clerkUserId, name: user.name, email: user.email, appUserId: appUser?._id ?? null },
      subscription: item
        ? {
            subscriptionId: sub?.id ?? null,
            itemId: item.id,
            plan: item.plan?.name ?? "Unknown plan",
            planKey: item.plan?.slug ?? null,
            isDefaultPlan: !!item.plan?.isDefault,
            status: cls!.status,
            clerkStatus: item.status,
            billingCycle: !paid ? "Free" : item.planPeriod === "annual" ? "Annual" : "Monthly",
            amount: access.canViewBilling && paid ? money(item.amount) : null,
            amountHidden: !access.canViewBilling && paid,
            startDate: item.createdAt,
            periodStart: item.periodStart,
            periodEnd: item.periodEnd,
            renewalDate: item.status === "ended" || item.canceledAt ? null : sub?.nextPayment?.date ?? item.periodEnd,
            expiresAt: item.endedAt ?? (item.canceledAt ? item.periodEnd : null),
            canceledAt: item.canceledAt,
            pastDueAt: item.pastDueAt,
            isFreeTrial: !!item.isFreeTrial,
            nextPayment: access.canViewBilling && sub?.nextPayment ? { amount: money(sub.nextPayment.amount), date: sub.nextPayment.date } : null,
          }
        : null,
      history: clerkHistory(sub),
      adminActions: log,
      memberships: memberships.map((m) => ({ organizationName: m.organizationName, seatAssigned: m.seatAssigned })),
      entitlements: { planName: ent.planName, configured: ent.configured, items: entitlements },
      actions: {
        cancelAtPeriodEnd: access.canManageSubscriptions && cancellable && !item?.canceledAt,
        cancelNow: access.canManageSubscriptions && cancellable,
      },
      access,
    });
  } catch (e) {
    return planErrorResponse(e, "Unable to load the subscription.");
  }
}

// POST /api/admin/billing/subscriptions/:clerkUserId
//   { action: "cancel", itemId, endNow } - Clerk billing.cancelSubscriptionItem.
// The only lifecycle operation Clerk's Backend API supports. The result is
// whatever Clerk returns; nothing is simulated or stored locally except the
// attributable action log entry.
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const clerkUserId = await clerkUserIdFrom(params);
  if (!clerkUserId) return NextResponse.json({ error: "Subscription not found." }, { status: 404 });
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const action = readString(body, "action", 20);
  const itemId = readString(body, "itemId", 100);
  const endNow = body?.endNow === true;
  if (action !== "cancel") return NextResponse.json({ error: "This action isn't supported by Clerk Billing." }, { status: 400 });

  const convex = getConvexClient();
  try {
    const access = await convex.query(api.billing.AdminGetBillingAccess, { token: session.token });
    if (!access.canManageSubscriptions) return NextResponse.json({ error: "You don't have permission to cancel subscriptions." }, { status: 403 });

    // Re-read the live state: the item must still be this user's current,
    // paid, active (or past-due) item.
    let detail;
    try {
      detail = await loadClerkSubscriptionDetail(clerkUserId);
    } catch {
      return NextResponse.json({ error: "Clerk Billing couldn't be reached. Nothing was changed." }, { status: 502 });
    }
    const item = currentItem(detail.sub);
    const paid = !!item && !item.plan?.isDefault && (item.amount?.amount ?? 0) > 0;
    if (!item || item.id !== itemId || !paid || (item.status !== "active" && item.status !== "past_due")) {
      return NextResponse.json({ error: "This subscription changed and can no longer be cancelled here. Refresh and try again." }, { status: 409 });
    }
    if (item.canceledAt && !endNow) {
      return NextResponse.json({ error: "This subscription is already set to cancel at the end of the period." }, { status: 409 });
    }

    const planName = item.plan?.name ?? "plan";
    const what = endNow ? "immediately" : "at the end of the current period";
    try {
      const client = await clerkClient();
      await client.billing.cancelSubscriptionItem(item.id, { endNow });
    } catch (e) {
      console.error("Clerk cancelSubscriptionItem failed", e instanceof Error ? e.message : e);
      await convex
        .mutation(api.billing.AdminLogSubscriptionAction, {
          token: session.token,
          clerkUserId,
          action: "Cancel",
          summary: `Cancel ${planName} ${what} failed in Clerk Billing.`,
          outcome: "Failed",
          providerRef: item.id,
          actor: session.username,
        })
        .catch(() => undefined);
      return NextResponse.json({ error: "Clerk Billing rejected the cancellation. Nothing was changed." }, { status: 502 });
    }

    invalidateUserEntitlements(clerkUserId);
    await refreshSubscriber(clerkUserId).catch(() => undefined);
    // Clerk has already applied the change; a logging failure must not be
    // reported as a failed cancellation.
    const logged = await convex
      .mutation(api.billing.AdminLogSubscriptionAction, {
        token: session.token,
        clerkUserId,
        action: "Cancel",
        summary: `${planName} cancelled ${what} (Clerk Billing).`,
        outcome: "Succeeded",
        providerRef: item.id,
        actor: session.username,
      })
      .then(() => true)
      .catch((e) => {
        console.error("Subscription action log failed", e instanceof Error ? e.message : e);
        return false;
      });
    return NextResponse.json({ ok: true, logged });
  } catch (e) {
    return planErrorResponse(e, "Unable to cancel the subscription.");
  }
}
