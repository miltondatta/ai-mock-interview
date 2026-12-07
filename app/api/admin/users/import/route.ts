import { NextRequest, NextResponse } from "next/server";
import { api } from "@/convex/_generated/api";
import { getAdminSession, getConvexClient } from "@/lib/adminAuth";
import { classifyRecords, countClassified, IMPORT_MAX_ROWS, type ImportRecord } from "@/lib/adminImport";
import { buildExistingLookup, publicImportJob } from "@/lib/adminImportServer";

export const dynamic = "force-dynamic";

const CHUNK = 500;

// GET /api/admin/users/import - recent imports (to resume an interrupted one).
export async function GET() {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  try {
    const jobs = await getConvexClient().query(api.adminUserImports.AdminListImports, { token: session.token, limit: 10 });
    return NextResponse.json({ imports: jobs.map((j) => publicImportJob({ ...j, _id: String(j._id) })) });
  } catch (e) {
    console.error("List imports failed:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "Unable to load recent imports." }, { status: 500 });
  }
}

function str(v: unknown, max: number) {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

// POST /api/admin/users/import - create an import job from mapped records.
// Body: { fileName, fileHash, mode: "invite" | "create", records: ImportRecord[], force?: boolean }
// Every record is re-validated here; invalid, duplicate and existing records
// are stored (and reported) but never provisioned. Nothing is provisioned by
// this call - processing runs in bounded batches via /[id]/process.
export async function POST(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const fileName = str(body?.fileName, 200) || "import";
  const fileHash = str(body?.fileHash, 128);
  const mode = body?.mode === "create" ? "create" : body?.mode === "invite" ? "invite" : null;
  const force = body?.force === true;
  const rawRecords = Array.isArray(body?.records) ? body.records : null;

  if (!mode) return NextResponse.json({ error: "Choose how users should be provisioned." }, { status: 400 });
  if (!/^[a-f0-9]{64}$/.test(fileHash)) return NextResponse.json({ error: "Missing file fingerprint." }, { status: 400 });
  if (!rawRecords || rawRecords.length === 0) return NextResponse.json({ error: "The file has no records." }, { status: 400 });
  if (rawRecords.length > IMPORT_MAX_ROWS) {
    return NextResponse.json({ error: `A file can contain at most ${IMPORT_MAX_ROWS.toLocaleString()} records.` }, { status: 400 });
  }

  const records: ImportRecord[] = rawRecords.map((r, i) => {
    const o = (r ?? {}) as Record<string, unknown>;
    const rowNumber = typeof o.rowNumber === "number" && Number.isFinite(o.rowNumber) ? Math.floor(o.rowNumber) : i + 2;
    return {
      rowNumber,
      fullName: str(o.fullName, 200).replace(/\s+/g, " "),
      email: str(o.email, 320),
      phone: str(o.phone, 40),
      role: str(o.role, 60),
    };
  });

  const convex = getConvexClient();
  try {
    // Repeat-import guard: the same file contents were already imported.
    if (!force) {
      const previous = await convex.query(api.adminUserImports.AdminFindImportByHash, { token: session.token, fileHash });
      if (previous) {
        return NextResponse.json(
          {
            error: "This file has already been imported.",
            previous: {
              id: String(previous._id),
              fileName: previous.fileName,
              createdAt: previous.createdAt,
              status: previous.status,
              createdBy: previous.createdBy,
            },
          },
          { status: 409 }
        );
      }
    }

    const lookup = await buildExistingLookup(session.token);
    const classified = classifyRecords(records, lookup);
    const counts = countClassified(classified);

    const importId = await convex.mutation(api.adminUserImports.AdminCreateImport, {
      token: session.token,
      fileName,
      fileHash,
      mode,
      createdBy: session.username,
      totalRecords: counts.total,
      invalidRecords: counts.invalid,
      duplicateRecords: counts.duplicate,
      existingRecords: counts.existing,
    });

    const rows = classified.map((r) => ({
      rowNumber: r.rowNumber,
      email: r.email,
      fullName: r.fullName,
      phone: r.phone || undefined,
      status: r.status === "valid" ? "pending" : r.status === "existing" ? "skipped" : r.status,
      reason: r.reason ?? undefined,
    }));
    for (let i = 0; i < rows.length; i += CHUNK) {
      await convex.mutation(api.adminUserImports.AdminAddImportRows, {
        token: session.token,
        importId,
        rows: rows.slice(i, i + CHUNK),
      });
    }
    await convex.mutation(api.adminUserImports.AdminStartImport, { token: session.token, importId });
    const job = await convex.query(api.adminUserImports.AdminGetImport, { token: session.token, importId });
    return NextResponse.json({ ok: true, import: job ? publicImportJob({ ...job, _id: String(job._id) }) : null });
  } catch (e) {
    console.error("Create import failed:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "Unable to start the import. No users were provisioned." }, { status: 500 });
  }
}
