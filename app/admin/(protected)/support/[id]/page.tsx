import { redirect } from "next/navigation";
import { getAdminSession } from "@/lib/adminAuth";
import TicketDetails from "../../../_components/support/TicketDetails";

export const dynamic = "force-dynamic";

// Ticket Details (M9).
export default async function AdminTicketPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getAdminSession();
  if (!session) redirect("/admin/login");
  const { id } = await params;
  return <TicketDetails id={id} />;
}
