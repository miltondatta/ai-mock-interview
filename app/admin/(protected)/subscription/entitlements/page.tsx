import { redirect } from "next/navigation";
import { getAdminSession } from "@/lib/adminAuth";
import EntitlementMatrix from "../../../_components/plans/EntitlementMatrix";

export const dynamic = "force-dynamic";

export default async function AdminEntitlementMatrixPage() {
  const session = await getAdminSession();
  if (!session) redirect("/admin/login");
  return <EntitlementMatrix />;
}
