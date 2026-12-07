import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getAdminSession } from "@/lib/adminAuth";
import EnterpriseBilling from "../../../_components/billing/EnterpriseBilling";

export const dynamic = "force-dynamic";

// Enterprise Contracts & Billing (M8).
export default async function AdminEnterpriseBillingPage() {
  const session = await getAdminSession();
  if (!session) redirect("/admin/login");
  return (
    <Suspense>
      <EnterpriseBilling />
    </Suspense>
  );
}
