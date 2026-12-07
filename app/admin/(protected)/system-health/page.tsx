import { redirect } from "next/navigation";
import { getAdminSession } from "@/lib/adminAuth";
import SystemHealthOverview from "../../_components/health/SystemHealthOverview";

export const dynamic = "force-dynamic";

// System Health Overview (M9).
export default async function AdminSystemHealthPage() {
  const session = await getAdminSession();
  if (!session) redirect("/admin/login");
  return <SystemHealthOverview />;
}
