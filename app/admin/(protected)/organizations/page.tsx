import { redirect } from "next/navigation";
import { getAdminSession } from "@/lib/adminAuth";
import OrganizationDirectory from "../../_components/organizations/OrganizationDirectory";

export const dynamic = "force-dynamic";

export default async function AdminOrganizationsPage() {
  const session = await getAdminSession();
  if (!session) redirect("/admin/login");
  return <OrganizationDirectory />;
}
