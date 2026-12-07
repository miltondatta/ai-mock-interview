import { notFound, redirect } from "next/navigation";
import { api } from "@/convex/_generated/api";
import { getAdminSession, getConvexClient } from "@/lib/adminAuth";
import type { AdminOrganization } from "@/lib/adminOrganizationShared";
import OrganizationForm from "../../../../_components/organizations/OrganizationForm";
import { SetBreadcrumbLabel } from "../../../../_components/breadcrumbStore";

export const dynamic = "force-dynamic";

export default async function AdminEditOrganizationPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getAdminSession();
  if (!session) redirect("/admin/login");
  const { id } = await params;
  const org = await getConvexClient().query(api.adminOrganizations.AdminGetOrganization, {
    token: session.token,
    id: decodeURIComponent(id),
  });
  if (!org) notFound();
  if (org.status === "Archived") redirect(`/admin/organizations/${org._id}`);
  return (
    <>
      <SetBreadcrumbLabel label={org.name} />
      <OrganizationForm mode="edit" initial={org as AdminOrganization} />
    </>
  );
}
