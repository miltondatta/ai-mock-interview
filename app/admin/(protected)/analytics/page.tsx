import { redirect } from "next/navigation";
import { getAdminSession } from "@/lib/adminAuth";
import UsageAnalytics from "../../_components/analytics/UsageAnalytics";

export const dynamic = "force-dynamic";

// Usage Analytics (M9) - replaces the "analytics" placeholder module.
export default async function AdminAnalyticsPage() {
  const session = await getAdminSession();
  if (!session) redirect("/admin/login");
  return <UsageAnalytics />;
}
