import { redirect } from "next/navigation";
import { getAdminSession } from "@/lib/adminAuth";
import RoleDirectory from "../../_components/roles/RoleDirectory";

export const dynamic = "force-dynamic";

export default async function AdminRolesPage() {
  const session = await getAdminSession();
  if (!session) redirect("/admin/login");
  return <RoleDirectory />;
}
