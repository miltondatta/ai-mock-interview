import { NextResponse } from "next/server";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { getAdminSession, getConvexClient } from "@/lib/adminAuth";
import { publicImportJob } from "@/lib/adminImportServer";

export const dynamic = "force-dynamic";

// GET /api/admin/users/import/:id - current state of one import.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const { id } = await params;
  try {
    const job = await getConvexClient().query(api.adminUserImports.AdminGetImport, {
      token: session.token,
      importId: id as Id<"AdminUserImportTable">,
    });
    if (!job) return NextResponse.json({ error: "Import not found." }, { status: 404 });
    return NextResponse.json({ import: publicImportJob({ ...job, _id: String(job._id) }) });
  } catch {
    return NextResponse.json({ error: "Import not found." }, { status: 404 });
  }
}
