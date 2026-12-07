import { redirect } from "next/navigation";
import { getAdminSession } from "@/lib/adminAuth";
import BulkImportWizard from "../../../_components/users/BulkImportWizard";

export const dynamic = "force-dynamic";

// Bulk User Import (M3).
export default async function AdminBulkImportPage() {
  const session = await getAdminSession();
  if (!session) redirect("/admin/login");

  return <BulkImportWizard />;
}
