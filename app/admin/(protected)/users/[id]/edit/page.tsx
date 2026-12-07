import { notFound, redirect } from "next/navigation";
import { getAdminSession } from "@/lib/adminAuth";
import { getAdminUserDetail } from "@/lib/adminUsers";
import UserForm from "../../../../_components/users/UserForm";
import { SetBreadcrumbLabel } from "../../../../_components/breadcrumbStore";

export const dynamic = "force-dynamic";

export default async function AdminEditUserPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getAdminSession();
  if (!session) redirect("/admin/login");

  const { id } = await params;
  const user = await getAdminUserDetail(decodeURIComponent(id), session.token);
  if (!user) notFound();

  return (
    <>
      <SetBreadcrumbLabel label={user.fullName || user.email || "User"} />
      <UserForm
        mode="edit"
        initial={{
          id: user.id,
          fullName: user.fullName,
          email: user.email,
          phone: user.phone ?? "",
          status: user.status,
          plan: user.subscription?.plan ?? null,
          hasSignInAccount: Boolean(user.clerkId),
        }}
      />
    </>
  );
}
