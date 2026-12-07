import { NextRequest, NextResponse } from "next/server";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { getAdminSession, getConvexClient } from "@/lib/adminAuth";
import { toCsv } from "@/lib/adminSpreadsheet";

export const dynamic = "force-dynamic";

const STATUS_LABEL: Record<string, string> = {
  pending: "Not processed yet",
  processing: "Not processed yet",
  succeeded: "Succeeded",
  skipped: "Skipped (existing)",
  invalid: "Invalid",
  duplicate: "Duplicate in file",
  failed: "Failed",
};

// GET /api/admin/users/import/:id/report?type=errors|summary - CSV download.
// errors: every record that was not provisioned, with its row number and reason.
// summary: totals plus every record and its outcome.
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const { id } = await params;
  const type = req.nextUrl.searchParams.get("type") === "summary" ? "summary" : "errors";
  const convex = getConvexClient();
  const importId = id as Id<"AdminUserImportTable">;

  let job, rows;
  try {
    [job, rows] = await Promise.all([
      convex.query(api.adminUserImports.AdminGetImport, { token: session.token, importId }),
      convex.query(api.adminUserImports.AdminListImportRows, { token: session.token, importId }),
    ]);
  } catch {
    return NextResponse.json({ error: "Import not found." }, { status: 404 });
  }
  if (!job) return NextResponse.json({ error: "Import not found." }, { status: 404 });

  const base = job.fileName.replace(/\.[^.]+$/, "").replace(/[^\w.-]+/g, "_").slice(0, 80) || "import";
  let csv: string;
  if (type === "errors") {
    const problems = rows.filter((r) => r.status !== "succeeded");
    csv = toCsv([
      ["Row", "Email Address", "Full Name", "Status", "Reason"],
      ...problems.map((r) => [r.rowNumber, r.email, r.fullName, STATUS_LABEL[r.status] ?? r.status, r.reason ?? ""]),
    ]);
  } else {
    csv = toCsv([
      ["Import Summary"],
      ["File", job.fileName],
      ["Provisioning", job.mode === "create" ? "Create accounts (no email)" : "Send Clerk invitations"],
      ["Started by", job.createdBy],
      ["Started at", new Date(job.createdAt).toISOString()],
      ["Status", job.status],
      ["Total Records", job.totalRecords],
      ["Successfully Processed", job.succeeded],
      ["Invitations Sent", job.invitationsSent],
      ["Accounts Created", job.accountsCreated],
      ["Existing Users Skipped", job.existingRecords],
      ["Invalid Records", job.invalidRecords],
      ["Duplicate Records", job.duplicateRecords],
      ["Failed Records", job.failed],
      ["Not Processed Yet", job.remaining],
      [],
      ["Row", "Email Address", "Full Name", "Outcome", "Reason"],
      ...rows.map((r) => [r.rowNumber, r.email, r.fullName, STATUS_LABEL[r.status] ?? r.status, r.reason ?? ""]),
    ]);
  }

  return new NextResponse("﻿" + csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${base}_${type === "errors" ? "error_report" : "import_summary"}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
