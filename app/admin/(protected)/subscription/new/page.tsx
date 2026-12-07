import { redirect } from "next/navigation";
import { getAdminSession } from "@/lib/adminAuth";
import PlanForm from "../../../_components/plans/PlanForm";

export const dynamic = "force-dynamic";

export default async function AdminCreatePlanPage() {
  const session = await getAdminSession();
  if (!session) redirect("/admin/login");
  return <PlanForm mode="create" />;
}
