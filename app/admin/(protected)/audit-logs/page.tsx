import { redirect } from "next/navigation";
import { getAdminSession } from "@/lib/adminAuth";
import AuditLogs from "../../_components/audit/AuditLogs";

export const dynamic = "force-dynamic";

// Activity & Audit Logs (M9) - replaces the "audit-logs" placeholder module.
export default async function AdminAuditLogsPage() {
  const session = await getAdminSession();
  if (!session) redirect("/admin/login");
  return <AuditLogs />;
}
