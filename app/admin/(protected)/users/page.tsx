import { redirect } from "next/navigation";
import { getAdminSession } from "@/lib/adminAuth";
import AllUsers from "../../_components/users/AllUsers";

export const dynamic = "force-dynamic";

// All Users directory (M2). Data is loaded client-side from
// /api/admin/users so the design's loading, empty and error states apply.
export default async function AdminUsersPage() {
  const session = await getAdminSession();
  if (!session) redirect("/admin/login");

  return <AllUsers />;
}
