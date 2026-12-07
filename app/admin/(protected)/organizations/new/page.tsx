import { redirect } from "next/navigation";
import { getAdminSession } from "@/lib/adminAuth";
import OrganizationForm from "../../../_components/organizations/OrganizationForm";

export const dynamic = "force-dynamic";

export default async function AdminCreateOrganizationPage() {
  const session = await getAdminSession();
  if (!session) redirect("/admin/login");
  return <OrganizationForm mode="create" />;
}
