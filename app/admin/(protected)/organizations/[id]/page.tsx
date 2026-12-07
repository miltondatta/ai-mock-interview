import { notFound, redirect } from "next/navigation";
import { api } from "@/convex/_generated/api";
import { getAdminSession, getConvexClient } from "@/lib/adminAuth";
import type { AdminOrganization } from "@/lib/adminOrganizationShared";
import OrganizationDetails from "../../../_components/organizations/OrganizationDetails";

export const dynamic = "force-dynamic";

export default async function AdminOrganizationDetailsPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getAdminSession();
  if (!session) redirect("/admin/login");
  const { id } = await params;
  const org = await getConvexClient().query(api.adminOrganizations.AdminGetOrganization, {
    token: session.token,
    id: decodeURIComponent(id),
  });
  if (!org) notFound();
  return <OrganizationDetails org={org as AdminOrganization} />;
}
