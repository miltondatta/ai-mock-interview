import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getAdminSession } from "@/lib/adminAuth";
import DepartmentsTeams from "../../../_components/organizations/DepartmentsTeams";

export const dynamic = "force-dynamic";

export default async function AdminDepartmentsTeamsPage() {
  const session = await getAdminSession();
  if (!session) redirect("/admin/login");
  return (
    <Suspense fallback={null}>
      <DepartmentsTeams />
    </Suspense>
  );
}
