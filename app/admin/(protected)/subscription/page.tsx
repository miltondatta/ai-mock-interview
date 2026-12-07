import { redirect } from "next/navigation";
import { getAdminSession } from "@/lib/adminAuth";
import PlanDirectory from "../../_components/plans/PlanDirectory";

export const dynamic = "force-dynamic";

// Subscription Plan Directory (M7). Plans come from Clerk Billing plus the
// app-side configuration. The previous AdminPlanTable screen
// (PlansManager.tsx, api.admin.ListPlans) is no longer rendered: it was an
// admin-only list unrelated to the Clerk plans customers subscribe to.
export default async function AdminSubscriptionPage() {
  const session = await getAdminSession();
  if (!session) redirect("/admin/login");
  return <PlanDirectory />;
}
