import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getAdminSession } from "@/lib/adminAuth";
import SeatAllocation from "../../../_components/organizations/SeatAllocation";

export const dynamic = "force-dynamic";

export default async function AdminSeatAllocationPage() {
  const session = await getAdminSession();
  if (!session) redirect("/admin/login");
  return (
    <Suspense fallback={null}>
      <SeatAllocation />
    </Suspense>
  );
}
