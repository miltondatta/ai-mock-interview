import { redirect } from "next/navigation";
import { getAdminSession } from "@/lib/adminAuth";
import RoleForm from "../../../../_components/roles/RoleForm";

export const dynamic = "force-dynamic";

export default async function AdminEditRolePage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getAdminSession();
  if (!session) redirect("/admin/login");
  const { id } = await params;
  let key = id;
  try {
    key = decodeURIComponent(id);
  } catch {
    // keep the raw segment
  }
  return <RoleForm key={key} mode="edit" roleKey={key.slice(0, 100)} />;
}
