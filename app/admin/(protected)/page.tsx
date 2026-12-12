import { redirect } from "next/navigation";
import { api } from "@/convex/_generated/api";
import { getAdminSession, getConvexClient } from "@/lib/adminAuth";
import { relativeTime } from "../_lib/format";
import DateRangeFilter from "../_components/dashboard/DateRangeFilter";
import KpiCards, { type Kpi, type KpiTone } from "../_components/dashboard/KpiCards";
import AnalyticsCharts from "../_components/dashboard/AnalyticsCharts";
import {
  IntegrationStatus,
  PendingEnterpriseRequests,
  RecentAdministrativeActivities,
  RecentUserRegistrations,
  SystemHealth,
  type HealthItem,
  type IntegrationItem,
} from "../_components/dashboard/OperationalSections";
import { DASHBOARD_RANGES, bucketLabel, parseDashboardRange } from "../_components/dashboard/ranges";

export const dynamic = "force-dynamic";

// M1 Admin Dashboard - approved MagicPath "Admin Dashboard" design
// (calmly-soil-9279). Metrics come from existing data only; anything without
// a data source is shown as unavailable rather than invented.

function compare(current: number, prior: number | null, rangeShort: string): { delta: string; tone: KpiTone } {
  if (prior === null) return { delta: `${current.toLocaleString()} this year`, tone: "neutral" };
  if (prior === 0) {
    return current === 0
      ? { delta: `No change vs prior ${rangeShort}`, tone: "neutral" }
      : { delta: `+${current.toLocaleString()} vs none in prior ${rangeShort}`, tone: "success" };
  }
  const pct = ((current - prior) / prior) * 100;
  const rounded = Math.round(pct * 10) / 10;
  if (rounded === 0) return { delta: `No change vs prior ${rangeShort}`, tone: "neutral" };
  return {
    delta: `${rounded > 0 ? "+" : ""}${rounded}% vs prior ${rangeShort}`,
    tone: rounded > 0 ? "success" : "destructive",
  };
}

const SYNC_STATUS: Record<string, string> = {
  success: "Operational",
  partial: "Degraded",
  failed: "Down",
  running: "Running",
};

const PROVIDER_NAMES: Record<string, string> = {
  himalayas: "Himalayas",
  jobicy: "Jobicy",
};

// Presence-only checks of server environment configuration. Values are never
// read into the page or sent to the client - only a boolean per integration.
function isSet(...keys: string[]) {
  return keys.every((k) => Boolean(process.env[k]));
}

export default async function AdminDashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const session = await getAdminSession();
  if (!session) redirect("/admin/login");

  const range = parseDashboardRange((await searchParams).range);
  const rangeShort = DASHBOARD_RANGES.find((r) => r.key === range)?.short ?? range;

  const data = await getConvexClient().query(api.admin.GetAdminDashboardOverview, {
    token: session.token,
    range,
  });

  const users = compare(data.newUsers, data.priorNewUsers, rangeShort);
  const active = compare(data.activeUsers, data.priorActiveUsers, rangeShort);
  const interviews = compare(data.completedInterviews, data.priorCompletedInterviews, rangeShort);
  const orgs = compare(data.newOrganizations, data.priorNewOrganizations, rangeShort);

  const kpis: Kpi[] = [
    {
      key: "users",
      label: "Total Users",
      value: data.totalUsers.toLocaleString(),
      delta:
        range === "ytd"
          ? `+${data.newUsers.toLocaleString()} YTD`
          : `+${data.newUsers.toLocaleString()} new · ${users.delta}`,
      deltaTone: data.newUsers > 0 ? "success" : "neutral",
    },
    {
      key: "active",
      label: "Active Users",
      value: data.activeUsers.toLocaleString(),
      delta: active.delta,
      deltaTone: active.tone,
    },
    {
      key: "orgs",
      label: "Total Organizations",
      value: data.totalOrganizations.toLocaleString(),
      delta:
        range === "ytd"
          ? `+${data.newOrganizations.toLocaleString()} YTD`
          : `+${data.newOrganizations.toLocaleString()} new · ${orgs.delta}`,
      deltaTone: data.newOrganizations > 0 ? "success" : "neutral",
    },
    {
      key: "subs",
      label: "Active Subscriptions",
      value: null,
      unavailableReason: "Managed in Clerk Billing",
    },
    {
      key: "interviews",
      label: "Completed Interviews",
      value: data.completedInterviews.toLocaleString(),
      delta: interviews.delta,
      deltaTone: interviews.tone,
    },
    {
      key: "revenue",
      label: "Monthly Revenue",
      value: null,
      unavailableReason: "No revenue data source",
    },
    {
      key: "invites",
      label: "Pending Invitations",
      value: null,
      unavailableReason: "Invitations not tracked yet",
    },
    {
      key: "seats",
      label: "Enterprise Seat Utilization",
      value: null,
      unavailableReason: "Seats not tracked yet",
    },
  ];

  const analytics = {
    registrationTrend: data.registrationTrend.map((b) => ({ label: bucketLabel(range, b.start), value: b.value })),
    interviewActivity: data.interviewActivity.map((b) => ({ label: bucketLabel(range, b.start), value: b.value })),
  };

  const health: HealthItem[] = [
    {
      id: "convex",
      name: "Convex Database",
      status: "Operational",
      detail: `Responded ${relativeTime(data.generatedAt)}`,
    },
    ...data.jobSync.map((j) => ({
      id: `sync-${j.provider}`,
      name: `${PROVIDER_NAMES[j.provider] ?? j.provider} Job Sync`,
      status: j.status ? SYNC_STATUS[j.status] ?? j.status : "No runs yet",
      detail: j.startedAt ? `Last run ${relativeTime(j.startedAt)}` : "No sync recorded",
    })),
    {
      id: "ai-interview",
      name: "AI Interview Service",
      status: "Not monitored",
      detail: "No health check available",
    },
  ];

  const configured = (ok: boolean) => (ok ? "Configured" : "Not configured");
  const integrations: IntegrationItem[] = [
    {
      id: "clerk",
      name: "Clerk Authentication",
      status: configured(isSet("CLERK_SECRET_KEY", "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY")),
      detail: "Candidate sign-in and billing",
    },
    {
      id: "elevenlabs",
      name: "ElevenLabs AI Interview",
      status: configured(isSet("ELEVENLABS_API_KEY")),
      detail: "Voice interview agent",
    },
    {
      id: "n8n",
      name: "n8n Automation",
      status: "Configured",
      detail: "Webhook endpoints set in application code",
    },
    {
      id: "imagekit",
      name: "ImageKit",
      status: configured(isSet("IMAGEKIT_URL_PUBLIC_KEY", "IMAGEKIT_URL_PRIVATE_KEY", "IMAGEKIT_URL_ENDPOINT")),
      detail: "Resume and media storage",
    },
    {
      id: "gemini",
      name: "Google Gemini",
      status: configured(isSet("GEMINI_API_KEY")),
      detail: "AI content generation",
    },
  ];

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Platform overview</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            A snapshot of users, organizations, revenue and platform health.
          </p>
        </div>
        <DateRangeFilter value={range} />
      </div>

      <KpiCards kpis={kpis} />

      <AnalyticsCharts data={analytics} />

      <section aria-label="Operational overview" className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <RecentUserRegistrations users={data.recentUsers} />
        <RecentAdministrativeActivities activities={data.recentAdminActivities} />
        <PendingEnterpriseRequests />
        <SystemHealth items={health} />
        <IntegrationStatus items={integrations} />
      </section>
    </div>
  );
}
