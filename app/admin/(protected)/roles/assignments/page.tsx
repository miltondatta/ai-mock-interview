import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getAdminSession } from "@/lib/adminAuth";
import RoleAssignment from "../../../_components/roles/RoleAssignment";

export const dynamic = "force-dynamic";

// Role Assignment. ?org=<organizationId> pre-selects an organization.
export default async function AdminRoleAssignmentPage() {
  const session = await getAdminSession();
  if (!session) redirect("/admin/login");
  return (
    <Suspense fallback={null}>
      <RoleAssignment />
    </Suspense>
  );
}
