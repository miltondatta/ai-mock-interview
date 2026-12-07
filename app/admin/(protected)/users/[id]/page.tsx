import { notFound, redirect } from "next/navigation";
import { getAdminSession } from "@/lib/adminAuth";
import { getAdminUserDetail } from "@/lib/adminUsers";
import UserDetails from "../../../_components/users/UserDetails";

export const dynamic = "force-dynamic";

export default async function AdminUserDetailsPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getAdminSession();
  if (!session) redirect("/admin/login");

  const { id } = await params;
  const user = await getAdminUserDetail(decodeURIComponent(id), session.token);
  if (!user) notFound();

  return <UserDetails user={user} />;
}
