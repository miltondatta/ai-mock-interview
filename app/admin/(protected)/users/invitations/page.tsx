import { redirect } from "next/navigation";
import { getAdminSession } from "@/lib/adminAuth";
import InvitationManagement from "../../../_components/users/InvitationManagement";

export const dynamic = "force-dynamic";

// Invitation Management (M3).
export default async function AdminInvitationsPage() {
  const session = await getAdminSession();
  if (!session) redirect("/admin/login");

  return <InvitationManagement />;
}
