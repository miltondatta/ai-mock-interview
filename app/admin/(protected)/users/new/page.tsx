import { redirect } from "next/navigation";
import { getAdminSession } from "@/lib/adminAuth";
import UserForm from "../../../_components/users/UserForm";

export const dynamic = "force-dynamic";

export default async function AdminCreateUserPage() {
  const session = await getAdminSession();
  if (!session) redirect("/admin/login");

  return <UserForm mode="create" />;
}
