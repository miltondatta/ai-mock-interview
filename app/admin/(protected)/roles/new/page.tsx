import { redirect } from "next/navigation";
import { getAdminSession } from "@/lib/adminAuth";
import RoleForm from "../../../_components/roles/RoleForm";

export const dynamic = "force-dynamic";

// Create Role. ?from=<roleKey> pre-fills the form from an existing role (Duplicate).
export default async function AdminCreateRolePage({ searchParams }: { searchParams: Promise<{ from?: string | string[] }> }) {
  const session = await getAdminSession();
  if (!session) redirect("/admin/login");
  const { from } = await searchParams;
  const fromKey = typeof from === "string" ? from.slice(0, 100) : undefined;
  return <RoleForm key={fromKey ?? "new"} mode="create" fromKey={fromKey} />;
}
