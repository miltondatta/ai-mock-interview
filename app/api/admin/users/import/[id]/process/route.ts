import { NextRequest, NextResponse } from "next/server";
import type { Id } from "@/convex/_generated/dataModel";
import { getAdminSession } from "@/lib/adminAuth";
import { IMPORT_BATCH_SIZE, processImportBatch, publicImportJob } from "@/lib/adminImportServer";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// POST /api/admin/users/import/:id/process - provisions the next batch of
// records (at most IMPORT_BATCH_SIZE). The wizard calls this repeatedly until
// nothing remains; an interrupted import resumes from where it stopped.
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const { id } = await params;
  try {
    const { job, rateLimited, claimed } = await processImportBatch({
      token: session.token,
      importId: id as Id<"AdminUserImportTable">,
      invitedBy: session.username,
      origin: req.nextUrl.origin,
    });
    if (!job) return NextResponse.json({ error: "Import not found." }, { status: 404 });
    return NextResponse.json({
      import: publicImportJob({ ...job, _id: String(job._id) }),
      rateLimited,
      claimed,
      batchSize: IMPORT_BATCH_SIZE,
    });
  } catch (e) {
    console.error("Import batch failed:", e instanceof Error ? e.message : e);
    return NextResponse.json(
      { error: "This batch couldn't be processed. Progress so far is saved; you can resume the import." },
      { status: 500 }
    );
  }
}
