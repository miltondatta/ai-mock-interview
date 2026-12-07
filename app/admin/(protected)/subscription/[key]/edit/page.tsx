import { redirect } from "next/navigation";
import { getAdminSession } from "@/lib/adminAuth";
import PlanForm from "../../../../_components/plans/PlanForm";

export const dynamic = "force-dynamic";

export default async function AdminEditPlanPage({
  params,
  searchParams,
}: {
  params: Promise<{ key: string }>;
  searchParams: Promise<{ view?: string | string[] }>;
}) {
  const session = await getAdminSession();
  if (!session) redirect("/admin/login");
  const { key: raw } = await params;
  const { view } = await searchParams;
  let key = raw;
  try {
    key = decodeURIComponent(raw);
  } catch {
    // keep the raw segment
  }
  const viewOnly = view === "1";
  return <PlanForm key={`${key}:${viewOnly}`} mode="edit" planKey={key.slice(0, 120)} viewOnly={viewOnly} />;
}
