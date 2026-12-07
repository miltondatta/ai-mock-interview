// Date range options for the Admin Dashboard (approved MagicPath design).
// Shared by the server page (data loading) and the client filter.

export type DashboardRange = "7d" | "30d" | "90d" | "ytd";

export const DASHBOARD_RANGES: { key: DashboardRange; label: string; short: string }[] = [
  { key: "7d", label: "Last 7 days", short: "7d" },
  { key: "30d", label: "Last 30 days", short: "30d" },
  { key: "90d", label: "Last 90 days", short: "90d" },
  { key: "ytd", label: "Year to date", short: "YTD" },
];

export const DEFAULT_DASHBOARD_RANGE: DashboardRange = "30d";

export function parseDashboardRange(value: string | string[] | undefined): DashboardRange {
  const v = Array.isArray(value) ? value[0] : value;
  return DASHBOARD_RANGES.some((r) => r.key === v) ? (v as DashboardRange) : DEFAULT_DASHBOARD_RANGE;
}

// Axis label for a trend bucket, based on its start timestamp.
export function bucketLabel(range: DashboardRange, start: number) {
  const d = new Date(start);
  if (range === "7d") return d.toLocaleDateString("en-US", { weekday: "short" });
  if (range === "ytd") return d.toLocaleDateString("en-US", { month: "short", timeZone: "UTC" });
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}
