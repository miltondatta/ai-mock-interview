import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getAdminSession } from "@/lib/adminAuth";
import PermissionMatrix from "../../../_components/roles/PermissionMatrix";

export const dynamic = "force-dynamic";

// Permission Matrix. ?role=<roleKey> selects the role.
export default async function AdminPermissionMatrixPage() {
  const session = await getAdminSession();
  if (!session) redirect("/admin/login");
  return (
    <Suspense fallback={null}>
      <PermissionMatrix />
    </Suspense>
  );
}
