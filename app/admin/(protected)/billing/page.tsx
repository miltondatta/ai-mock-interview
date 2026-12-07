import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getAdminSession } from "@/lib/adminAuth";
import SubscriptionManagement from "../../_components/billing/SubscriptionManagement";

export const dynamic = "force-dynamic";

// Subscription Management (M8).
export default async function AdminBillingPage() {
  const session = await getAdminSession();
  if (!session) redirect("/admin/login");
  return (
    <Suspense>
      <SubscriptionManagement />
    </Suspense>
  );
}
