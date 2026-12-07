import { redirect } from "next/navigation";
import { getAdminSession } from "@/lib/adminAuth";
import SupportManagement from "../../_components/support/SupportManagement";

export const dynamic = "force-dynamic";

// Support Management (M9) - replaces the "support" placeholder module.
export default async function AdminSupportPage() {
  const session = await getAdminSession();
  if (!session) redirect("/admin/login");
  return <SupportManagement />;
}
