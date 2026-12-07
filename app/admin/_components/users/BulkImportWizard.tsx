"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Check,
  CircleCheck,
  CircleX,
  CloudUpload,
  Download,
  FileSpreadsheet,
  FileText,
  Info,
  LoaderCircle,
  RotateCw,
  TriangleAlert,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import {
  autoMapColumns,
  classifyRecords,
  countClassified,
  extractRecords,
  IMPORT_FIELDS,
  IMPORT_MAX_FILE_BYTES,
  IMPORT_MAX_ROWS,
  INVITATION_EXPIRY_DAYS,
  missingRequiredFields,
  TEMPLATE_ROWS,
  type ClassifiedRecord,
  type ColumnMapping,
  type ExistingLookup,
  type ImportField,
} from "@/lib/adminImport";
import { buildXlsx, downloadBlob, parseCsv, parseXlsx, toCsv, toSheetData, type SheetData } from "@/lib/adminSpreadsheet";
import type { PublicImportJob } from "@/lib/adminImportServer";
import ConfirmDialog from "../ConfirmDialog";
import { formatDateTime } from "../../_lib/format";

// Bulk User Import wizard - approved MagicPath design "richly-flood-2297".
// The file is parsed in the browser; records are re-validated and provisioned
// on the server in bounded batches through Clerk (invitations or accounts).

const FOCUS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";

const STEPS = [
  "Download Template",
  "Upload File",
  "Map Columns",
  "Validate Records",
  "Duplicates & Errors",
  "Assign Org & Dept",
  "Assign Role & Plan",
  "Preview Users",
  "Confirm Import",
  "Results",
];

const PREVIEW_LIMIT = 100;
const ISSUE_LIMIT = 200;
const UNSUPPORTED_COLUMN_RE = /organi[sz]ation|org code|company|department|team|plan|subscription/i;

type LoadedFile = { name: string; size: number; hash: string };
type Mode = "invite" | "create";

function formatBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

async function sha256Hex(buf: ArrayBuffer) {
  const digest = await crypto.subtle.digest("SHA-256", buf);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

function readFileWithProgress(file: File, onProgress: (pct: number) => void): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onprogress = (e) => {
      if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100));
    };
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(new Error("The file couldn't be read."));
    reader.readAsArrayBuffer(file);
  });
}

/* --------------------------------- Pieces --------------------------------- */

function Section({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6">
      <h2 className="text-base font-bold text-foreground">{title}</h2>
      {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      <div className="mt-5">{children}</div>
    </div>
  );
}

function Stepper({
  step,
  maxStep,
  locked,
  onJump,
}: {
  step: number;
  maxStep: number;
  locked: boolean;
  onJump: (s: number) => void;
}) {
  const pct = ((step - 1) / (STEPS.length - 1)) * 100;
  return (
    <div>
      <div className="flex items-center justify-between text-xs font-medium text-muted-foreground">
        <span>
          Step {step} of {STEPS.length}
        </span>
        <span className="font-semibold text-foreground">{STEPS[step - 1]}</span>
      </div>
      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-muted">
        <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${pct}%` }} />
      </div>
      <div className="mt-3 flex gap-1 overflow-x-auto pb-1">
        {STEPS.map((label, i) => {
          const n = i + 1;
          const done = n < step;
          const current = n === step;
          const reachable = !locked && n <= maxStep;
          return (
            <button
              key={label}
              type="button"
              disabled={!reachable}
              onClick={() => reachable && onJump(n)}
              title={label}
              aria-label={`Step ${n}: ${label}`}
              aria-current={current ? "step" : undefined}
              className={cn(
                "flex size-6 shrink-0 items-center justify-center rounded-full text-[10px] font-bold transition-colors",
                current
                  ? "bg-primary text-primary-foreground"
                  : done
                    ? "bg-success/15 text-success"
                    : reachable
                      ? "bg-muted text-muted-foreground hover:bg-accent"
                      : "bg-muted/50 text-muted-foreground/40"
              )}
            >
              {done ? <Check className="size-3" /> : n}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function Tiles({ items, cols = 4 }: { items: { label: string; value: number; tone?: string }[]; cols?: 3 | 4 | 5 | 6 }) {
  return (
    <div
      className={cn(
        "grid grid-cols-2 gap-3",
        cols === 3 && "sm:grid-cols-3",
        cols === 4 && "sm:grid-cols-4",
        cols === 5 && "sm:grid-cols-5",
        cols === 6 && "sm:grid-cols-3 lg:grid-cols-6"
      )}
    >
      {items.map((t) => (
        <div key={t.label} className="rounded-xl border border-border bg-muted/40 p-4 text-center">
          <p className={cn("text-2xl font-bold", t.tone ?? "text-foreground")}>{t.value.toLocaleString()}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">{t.label}</p>
        </div>
      ))}
    </div>
  );
}

function Notice({ tone = "info", children }: { tone?: "info" | "warning" | "error" | "success"; children: React.ReactNode }) {
  const Icon = tone === "warning" ? TriangleAlert : tone === "error" ? CircleX : tone === "success" ? CircleCheck : Info;
  return (
    <div
      className={cn(
        "flex items-start gap-2 rounded-xl border px-4 py-3 text-sm",
        tone === "warning" && "border-warning/30 bg-warning/10 text-warning-foreground",
        tone === "error" && "border-destructive/30 bg-destructive/10 text-destructive",
        tone === "success" && "border-success/30 bg-success/10 text-success",
        tone === "info" && "border-border bg-muted/40 text-muted-foreground"
      )}
    >
      <Icon className="mt-0.5 size-4 shrink-0" />
      <div className="min-w-0">{children}</div>
    </div>
  );
}

function IssueBadge({ r }: { r: ClassifiedRecord }) {
  const warn = r.status === "duplicate" || r.status === "existing";
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold",
        warn ? "bg-warning/15 text-warning-foreground" : "bg-destructive/10 text-destructive"
      )}
    >
      {warn ? <TriangleAlert className="size-3 shrink-0" /> : <CircleX className="size-3 shrink-0" />}
      {r.reason}
    </span>
  );
}

const selectClass = cn(
  "rounded-xl border border-border bg-card px-3.5 py-2.5 text-sm text-foreground disabled:cursor-not-allowed disabled:bg-muted/60 disabled:text-muted-foreground",
  FOCUS
);

/* --------------------------------- Screen --------------------------------- */

export default function BulkImportWizard() {
  const router = useRouter();
  const [step, setStep] = useState(1);
  const [maxStep, setMaxStep] = useState(1);

  // Step 1 - unfinished imports that can be resumed.
  const [recent, setRecent] = useState<PublicImportJob[]>([]);

  // Step 2 - file.
  const [file, setFile] = useState<LoadedFile | null>(null);
  const [sheet, setSheet] = useState<SheetData | null>(null);
  const [readProgress, setReadProgress] = useState<number | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  // Step 3 - mapping.
  const [mapping, setMapping] = useState<ColumnMapping>({});

  // Step 4 - validation.
  const [validating, setValidating] = useState(false);
  const [lookup, setLookup] = useState<ExistingLookup | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);

  // Step 5 - options.
  const [skipProblems, setSkipProblems] = useState(true);
  const [mode, setMode] = useState<Mode>("invite");

  // Steps 9-10 - processing.
  const [job, setJob] = useState<PublicImportJob | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [processError, setProcessError] = useState<string | null>(null);
  const [repeatOf, setRepeatOf] = useState<{ fileName: string; createdAt: number; createdBy: string } | null>(null);
  const stopRef = useRef(false);

  /* ------------------------------ Derived data ----------------------------- */
  const records = useMemo(() => (sheet ? extractRecords(sheet.rows, mapping) : []), [sheet, mapping]);
  const classified = useMemo(() => (lookup ? classifyRecords(records, lookup) : []), [records, lookup]);
  const counts = useMemo(() => countClassified(classified), [classified]);
  const problems = useMemo(() => classified.filter((r) => r.status !== "valid"), [classified]);
  const validRows = useMemo(() => classified.filter((r) => r.status === "valid"), [classified]);
  const missing = useMemo(() => missingRequiredFields(mapping), [mapping]);
  const unsupportedColumns = useMemo(
    () => (sheet ? sheet.headers.filter((h, i) => !mapping[i] && UNSUPPORTED_COLUMN_RE.test(h)) : []),
    [sheet, mapping]
  );
  const locked = processing || submitting || Boolean(job);

  /* -------------------------------- Effects -------------------------------- */
  useEffect(() => {
    let alive = true;
    fetch("/api/admin/users/import", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { imports: [] }))
      .then((d) => {
        if (alive) setRecent((d.imports ?? []).filter((j: PublicImportJob) => j.status === "processing" && j.remaining > 0));
      })
      .catch(() => {});
    return () => {
      alive = false;
      stopRef.current = true;
    };
  }, []);

  useEffect(() => {
    if (!processing) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [processing]);

  /* -------------------------------- Actions -------------------------------- */
  const goTo = (n: number) => {
    const next = Math.min(Math.max(n, 1), STEPS.length);
    setStep(next);
    setMaxStep((m) => Math.max(m, next));
  };

  const resetValidation = () => {
    setLookup(null);
    setValidationError(null);
    setMaxStep((m) => Math.min(m, 4));
  };

  const resetAll = () => {
    stopRef.current = true;
    setStep(1);
    setMaxStep(1);
    setFile(null);
    setSheet(null);
    setReadProgress(null);
    setFileError(null);
    setMapping({});
    setLookup(null);
    setValidationError(null);
    setSkipProblems(true);
    setMode("invite");
    setJob(null);
    setProcessError(null);
    setRepeatOf(null);
  };

  const removeFile = () => {
    setFile(null);
    setSheet(null);
    setReadProgress(null);
    setFileError(null);
    setMapping({});
    resetValidation();
    setMaxStep(2);
    if (inputRef.current) inputRef.current.value = "";
  };

  const loadFile = async (f: File) => {
    setFileError(null);
    setFile(null);
    setSheet(null);
    resetValidation();
    setMaxStep(2);
    const lower = f.name.toLowerCase();
    const isXlsx = lower.endsWith(".xlsx");
    const isCsv = lower.endsWith(".csv");
    if (lower.endsWith(".xls")) {
      setFileError("Legacy .xls files aren't supported. Save the sheet as .xlsx or .csv and upload it again.");
      return;
    }
    if (!isXlsx && !isCsv) {
      setFileError("Unsupported file type. Upload a .csv or .xlsx file.");
      return;
    }
    if (f.size > IMPORT_MAX_FILE_BYTES) {
      setFileError(`The file is ${formatBytes(f.size)}. The maximum size is ${formatBytes(IMPORT_MAX_FILE_BYTES)}.`);
      return;
    }
    if (f.size === 0) {
      setFileError("The file is empty.");
      return;
    }
    try {
      setReadProgress(0);
      const buf = await readFileWithProgress(f, setReadProgress);
      const raw = isXlsx ? await parseXlsx(buf) : parseCsv(new TextDecoder("utf-8").decode(buf));
      const data = toSheetData(raw);
      if (data.headers.length === 0) throw new Error("The file has no header row.");
      const dataRows = data.rows.filter((r) => r.some((c) => c !== ""));
      if (dataRows.length === 0) throw new Error("The file has a header row but no user records.");
      if (dataRows.length > IMPORT_MAX_ROWS) {
        throw new Error(`The file has ${dataRows.length.toLocaleString()} records. The maximum is ${IMPORT_MAX_ROWS.toLocaleString()}.`);
      }
      const hash = await sha256Hex(buf);
      setFile({ name: f.name, size: f.size, hash });
      setSheet(data);
      setMapping(autoMapColumns(data.headers));
    } catch (e) {
      setFileError(e instanceof Error ? e.message : "The file couldn't be read.");
    } finally {
      setReadProgress(null);
    }
  };

  const runValidation = async () => {
    setValidating(true);
    setValidationError(null);
    try {
      const emails = [...new Set(records.map((r) => r.email.toLowerCase()).filter(Boolean))];
      const res = await fetch("/api/admin/users/import/validate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ emails }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) {
        router.replace("/admin/login");
        return;
      }
      if (!res.ok) throw new Error(data?.error || "Validation failed.");
      setLookup({ users: data.users ?? {}, pendingInvitations: data.pendingInvitations ?? {} });
    } catch (e) {
      setValidationError(e instanceof Error ? e.message : "Validation failed.");
    } finally {
      setValidating(false);
    }
  };

  const downloadProblemReport = () => {
    const csv = toCsv([
      ["Row", "Email Address", "Full Name", "Issue"],
      ...problems.map((r) => [r.rowNumber, r.email, r.fullName, r.reason ?? ""]),
    ]);
    downloadBlob(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }), "import_error_report.csv");
  };

  const runProcessing = useCallback(
    async (importId: string) => {
      stopRef.current = false;
      setProcessing(true);
      setProcessError(null);
      try {
        while (!stopRef.current) {
          const res = await fetch(`/api/admin/users/import/${importId}/process`, { method: "POST" });
          const data = await res.json().catch(() => ({}));
          if (res.status === 401) {
            router.replace("/admin/login");
            return;
          }
          if (!res.ok) throw new Error(data?.error || "Processing stopped unexpectedly.");
          const updated: PublicImportJob = data.import;
          setJob(updated);
          if (updated.status === "completed" || updated.remaining === 0) {
            setStep(10);
            setMaxStep(10);
            break;
          }
          if (updated.status !== "processing") {
            throw new Error(`This import can't be processed (status: ${updated.status}).`);
          }
          if (data.rateLimited) {
            // Clerk rate limit: the batch was released untouched; wait and continue.
            await new Promise((r) => setTimeout(r, 6000));
          } else if (data.claimed === 0) {
            // Remaining records are being processed by another open session;
            // they are reclaimed automatically if that session stopped.
            await new Promise((r) => setTimeout(r, 10000));
          }
        }
      } catch (e) {
        setProcessError(
          `${e instanceof Error ? e.message : "Processing stopped unexpectedly."} Progress is saved - resume to continue.`
        );
      } finally {
        setProcessing(false);
      }
    },
    [router]
  );

  const startImport = async (force = false) => {
    if (!file) return;
    setSubmitting(true);
    setProcessError(null);
    try {
      const res = await fetch("/api/admin/users/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fileName: file.name,
          fileHash: file.hash,
          mode,
          force,
          records: records.map((r) => ({
            rowNumber: r.rowNumber,
            fullName: r.fullName,
            email: r.email,
            phone: r.phone,
            role: r.role,
          })),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) {
        router.replace("/admin/login");
        return;
      }
      if (res.status === 409 && data.previous) {
        setRepeatOf(data.previous);
        return;
      }
      if (!res.ok || !data.import) throw new Error(data?.error || "Unable to start the import.");
      setRepeatOf(null);
      setJob(data.import);
      if (data.import.status === "completed") {
        goTo(10);
      } else {
        void runProcessing(data.import.id);
      }
    } catch (e) {
      setProcessError(e instanceof Error ? e.message : "Unable to start the import.");
    } finally {
      setSubmitting(false);
    }
  };

  const resumeImport = (j: PublicImportJob) => {
    setJob(j);
    setStep(9);
    setMaxStep(9);
    void runProcessing(j.id);
  };

  /* --------------------------------- Steps --------------------------------- */
  const canContinue =
    step === 2
      ? Boolean(sheet)
      : step === 3
        ? missing.length === 0
        : step === 4
          ? Boolean(lookup) && !validating
          : step === 5
            ? validRows.length > 0 && (problems.length === 0 || skipProblems)
            : true;

  const processedSoFar = job ? job.totalRecords - job.remaining : 0;
  const jobPct = job && job.totalRecords > 0 ? Math.round((processedSoFar / job.totalRecords) * 100) : 0;

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Bulk User Import</h1>
          <p className="mt-1 text-sm text-muted-foreground">Import many users at once from a CSV or XLSX file.</p>
        </div>
        <Link
          href="/admin/users/invitations"
          className={cn("shrink-0 text-sm font-semibold text-primary hover:underline", FOCUS)}
        >
          View invitations
        </Link>
      </div>

      <Stepper step={step} maxStep={maxStep} locked={locked} onJump={setStep} />

      {/* Step 1 - Template & instructions */}
      {step === 1 && (
        <>
          {recent.length > 0 && (
            <Notice tone="warning">
              <p className="font-semibold">Unfinished import{recent.length > 1 ? "s" : ""}</p>
              <ul className="mt-1 flex flex-col gap-1.5">
                {recent.map((j) => (
                  <li key={j.id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span>
                      {j.fileName} · started {formatDateTime(j.createdAt)} by {j.createdBy} ·{" "}
                      {j.remaining.toLocaleString()} record{j.remaining === 1 ? "" : "s"} not processed yet
                    </span>
                    <button
                      type="button"
                      onClick={() => resumeImport(j)}
                      className={cn("flex items-center gap-1 text-xs font-semibold underline underline-offset-2", FOCUS)}
                    >
                      <RotateCw className="size-3" /> Resume
                    </button>
                  </li>
                ))}
              </ul>
            </Notice>
          )}
          <Section title="Download the import template" description="Start from the official template so your columns map correctly.">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() =>
                  downloadBlob(
                    new Blob(["﻿" + toCsv(TEMPLATE_ROWS)], { type: "text/csv;charset=utf-8" }),
                    "users_import_template.csv"
                  )
                }
                className={cn(
                  "flex items-center gap-3 rounded-xl border border-border p-4 text-left transition-colors hover:border-primary hover:bg-primary/5",
                  FOCUS
                )}
              >
                <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <FileText className="size-5" />
                </span>
                <span>
                  <span className="block text-sm font-semibold text-foreground">Download CSV template</span>
                  <span className="block text-xs text-muted-foreground">users_import_template.csv</span>
                </span>
              </button>
              <button
                type="button"
                onClick={() => downloadBlob(buildXlsx(TEMPLATE_ROWS), "users_import_template.xlsx")}
                className={cn(
                  "flex items-center gap-3 rounded-xl border border-border p-4 text-left transition-colors hover:border-primary hover:bg-primary/5",
                  FOCUS
                )}
              >
                <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <FileSpreadsheet className="size-5" />
                </span>
                <span>
                  <span className="block text-sm font-semibold text-foreground">Download XLSX template</span>
                  <span className="block text-xs text-muted-foreground">users_import_template.xlsx</span>
                </span>
              </button>
            </div>
            <ul className="mt-5 flex flex-col gap-1.5 text-xs text-muted-foreground">
              <li>• Keep the header row exactly as provided.</li>
              <li>• One user per row; required columns are Full Name and Email Address.</li>
              <li>• You can map your own column names to our fields in the next steps.</li>
              <li>
                • CSV or XLSX (first worksheet), up to {formatBytes(IMPORT_MAX_FILE_BYTES)} and{" "}
                {IMPORT_MAX_ROWS.toLocaleString()} rows.
              </li>
            </ul>
            <div className="mt-5 overflow-x-auto rounded-xl border border-border">
              <table className="w-full min-w-[480px] text-left text-sm">
                <thead>
                  <tr className="border-b border-border text-xs font-medium text-muted-foreground">
                    <th className="px-3 py-2">Column</th>
                    <th className="px-3 py-2">Required</th>
                    <th className="px-3 py-2">Accepted values</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  <tr>
                    <td className="px-3 py-2 font-medium text-foreground">Full Name</td>
                    <td className="px-3 py-2 text-foreground/80">Yes</td>
                    <td className="px-3 py-2 text-muted-foreground">Up to 120 characters</td>
                  </tr>
                  <tr>
                    <td className="px-3 py-2 font-medium text-foreground">Email Address</td>
                    <td className="px-3 py-2 text-foreground/80">Yes</td>
                    <td className="px-3 py-2 text-muted-foreground">A valid, unique email address</td>
                  </tr>
                  <tr>
                    <td className="px-3 py-2 font-medium text-foreground">Phone Number</td>
                    <td className="px-3 py-2 text-foreground/80">No</td>
                    <td className="px-3 py-2 text-muted-foreground">Digits, spaces, +, -, ( ), .</td>
                  </tr>
                  <tr>
                    <td className="px-3 py-2 font-medium text-foreground">Role</td>
                    <td className="px-3 py-2 text-foreground/80">No</td>
                    <td className="px-3 py-2 text-muted-foreground">Candidate (the only user role today)</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p className="mt-3 text-xs text-muted-foreground">
              Organization Code, Department and Subscription Plan columns aren&apos;t supported yet: there is no
              organization model (Organizations milestone), and plans are chosen by users in Clerk Billing.
            </p>
          </Section>
        </>
      )}

      {/* Step 2 - Upload */}
      {step === 2 && (
        <Section title="Upload your file" description="Upload the CSV or XLSX file containing the users you want to import.">
          <div
            onDragEnter={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              setDragActive(false);
              const f = e.dataTransfer.files?.[0];
              if (f) void loadFile(f);
            }}
            className={cn(
              "flex flex-col items-center gap-3 rounded-2xl border-2 border-dashed px-6 py-12 text-center transition-colors",
              dragActive ? "border-primary bg-primary/5" : "border-border"
            )}
          >
            <span className="flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary">
              <CloudUpload className="size-6" />
            </span>
            <p className="text-sm font-semibold text-foreground">Drag and drop your file here</p>
            <p className="text-xs text-muted-foreground">
              CSV or XLSX, up to {IMPORT_MAX_ROWS.toLocaleString()} rows ({formatBytes(IMPORT_MAX_FILE_BYTES)} max)
            </p>
            <input
              ref={inputRef}
              type="file"
              accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              className="sr-only"
              aria-label="Choose a CSV or XLSX file"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void loadFile(f);
              }}
            />
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              disabled={readProgress !== null}
              className={cn(
                "mt-2 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground shadow-sm hover:opacity-90 disabled:opacity-60",
                FOCUS
              )}
            >
              Choose File
            </button>
          </div>

          {readProgress !== null && (
            <div className="mt-4 rounded-xl border border-border bg-muted/40 px-4 py-3">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span className="flex items-center gap-2">
                  <LoaderCircle className="size-3.5 animate-spin" /> Reading file…
                </span>
                <span>{readProgress}%</span>
              </div>
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-muted">
                <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${readProgress}%` }} />
              </div>
            </div>
          )}

          {fileError && (
            <div className="mt-4">
              <Notice tone="error">{fileError}</Notice>
            </div>
          )}

          {file && sheet && (
            <div className="mt-4 flex items-center gap-3 rounded-xl border border-success/30 bg-success/10 px-4 py-3">
              <FileSpreadsheet className="size-5 shrink-0 text-success" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-foreground">{file.name}</p>
                <p className="text-xs text-muted-foreground">
                  {sheet.rows.filter((r) => r.some((c) => c !== "")).length.toLocaleString()} rows detected ·{" "}
                  {formatBytes(file.size)}
                </p>
              </div>
              <CircleCheck className="size-4 shrink-0 text-success" />
              <button
                type="button"
                onClick={removeFile}
                aria-label="Remove file"
                className={cn("flex size-7 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted", FOCUS)}
              >
                <X className="size-4" />
              </button>
            </div>
          )}
          <p className="mt-3 text-xs text-muted-foreground">
            The file is read in your browser; only the mapped user records are sent to the server. The file itself is not stored.
          </p>
        </Section>
      )}

      {/* Step 3 - Mapping */}
      {step === 3 && sheet && (
        <Section title="Map your columns" description="Match each column in your file to a VivaLoops field.">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[620px] text-left text-sm">
              <thead>
                <tr className="text-xs font-medium text-muted-foreground">
                  <th className="pb-2">Source Column</th>
                  <th className="pb-2">Sample Value</th>
                  <th className="pb-2">Maps To</th>
                  <th className="pb-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {sheet.headers.map((h, i) => {
                  const sample = sheet.rows.find((r) => (r[i] ?? "") !== "")?.[i] ?? "";
                  const current = mapping[i] ?? "";
                  const usedElsewhere = new Set(
                    Object.entries(mapping)
                      .filter(([k, f]) => Number(k) !== i && f)
                      .map(([, f]) => f)
                  );
                  return (
                    <tr key={`${h}-${i}`}>
                      <td className="py-2.5 pr-3 font-medium text-foreground">{h}</td>
                      <td className="max-w-[200px] truncate py-2.5 pr-3 text-muted-foreground">{sample || "—"}</td>
                      <td className="py-2.5 pr-3">
                        <select
                          value={current}
                          aria-label={`Map ${h} to`}
                          onChange={(e) => {
                            setMapping((m) => ({ ...m, [i]: e.target.value as ImportField | "" }));
                            resetValidation();
                          }}
                          className={cn("rounded-lg border border-border bg-card px-2.5 py-1.5 text-sm text-foreground", FOCUS)}
                        >
                          <option value="">Do not import</option>
                          {IMPORT_FIELDS.map((f) => (
                            <option key={f.key} value={f.key} disabled={usedElsewhere.has(f.key)}>
                              {f.label}
                              {f.required ? " *" : ""}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-2.5">
                        {current ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-success/15 px-2.5 py-1 text-xs font-semibold text-success">
                            <Check className="size-3" /> Mapped
                          </span>
                        ) : (
                          <span className="inline-flex items-center rounded-full bg-muted px-2.5 py-1 text-xs font-semibold text-muted-foreground">
                            Not imported
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="mt-4 flex flex-col gap-3">
            {missing.length > 0 ? (
              <Notice tone="warning">
                Missing required field{missing.length > 1 ? "s" : ""}: {missing.map((f) => f.label).join(", ")}. Map a column
                to {missing.length > 1 ? "each" : "it"} to continue.
              </Notice>
            ) : (
              <Notice tone="success">All required fields are mapped.</Notice>
            )}
            {unsupportedColumns.length > 0 && (
              <Notice>
                {unsupportedColumns.join(", ")} can&apos;t be imported yet and will be ignored (no organization model; plans are
                managed in Clerk Billing).
              </Notice>
            )}
          </div>
        </Section>
      )}

      {/* Step 4 - Validation */}
      {step === 4 && (
        <Section title="Validate records" description="We'll check every row for required fields, formatting, duplicates and existing accounts.">
          {!lookup && !validating && (
            <button
              type="button"
              onClick={runValidation}
              className={cn(
                "rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground shadow-sm hover:opacity-90",
                FOCUS
              )}
            >
              Run Validation
            </button>
          )}
          {validating && (
            <div className="flex items-center gap-3 rounded-xl border border-border bg-muted/40 px-4 py-6 text-sm text-muted-foreground">
              <LoaderCircle className="size-4 animate-spin" /> Validating {records.length.toLocaleString()} records…
            </div>
          )}
          {validationError && (
            <div className="mt-4">
              <Notice tone="error">{validationError}</Notice>
            </div>
          )}
          {lookup && !validating && (
            <>
              <Tiles
                cols={5}
                items={[
                  { label: "Total Records", value: counts.total },
                  { label: "Valid Records", value: counts.valid, tone: "text-success" },
                  { label: "Invalid Records", value: counts.invalid, tone: "text-destructive" },
                  { label: "Duplicate Records", value: counts.duplicate, tone: "text-warning-foreground" },
                  { label: "Existing Users", value: counts.existing, tone: "text-warning-foreground" },
                ]}
              />
              <button
                type="button"
                onClick={runValidation}
                className={cn("mt-4 flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline", FOCUS)}
              >
                <RotateCw className="size-3" /> Run validation again
              </button>
            </>
          )}
        </Section>
      )}

      {/* Step 5 - Duplicates, errors & provisioning options */}
      {step === 5 && (
        <>
          <Section title="Duplicates & errors" description="Review the records that need attention before importing.">
            {problems.length === 0 ? (
              <Notice tone="success">No issues found. All {counts.valid.toLocaleString()} records are valid.</Notice>
            ) : (
              <>
                <div className="overflow-x-auto rounded-xl border border-border">
                  <table className="w-full min-w-[560px] text-left text-sm">
                    <thead>
                      <tr className="border-b border-border text-xs font-medium text-muted-foreground">
                        <th className="px-3 py-2">Row</th>
                        <th className="px-3 py-2">Name</th>
                        <th className="px-3 py-2">Email</th>
                        <th className="px-3 py-2">Issue</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {problems.slice(0, ISSUE_LIMIT).map((r) => (
                        <tr key={r.rowNumber}>
                          <td className="px-3 py-2 text-muted-foreground">{r.rowNumber}</td>
                          <td className="px-3 py-2 text-foreground">
                            {r.fullName || <span className="italic text-muted-foreground">Missing</span>}
                          </td>
                          <td className="px-3 py-2 text-foreground">
                            {r.email || <span className="italic text-muted-foreground">Missing</span>}
                          </td>
                          <td className="px-3 py-2">
                            <IssueBadge r={r} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {problems.length > ISSUE_LIMIT && (
                  <p className="mt-2 text-xs text-muted-foreground">
                    Showing the first {ISSUE_LIMIT} of {problems.length.toLocaleString()} records with issues. Download the error
                    report for the full list.
                  </p>
                )}
                <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <label className="flex items-center gap-2.5 text-sm text-foreground">
                    <input
                      type="checkbox"
                      checked={skipProblems}
                      onChange={() => setSkipProblems((v) => !v)}
                      className="size-4 rounded border-border accent-[var(--primary)]"
                    />
                    Skip the {problems.length.toLocaleString()} invalid/duplicate/existing records and import the remaining
                    valid records
                  </label>
                  <button
                    type="button"
                    onClick={downloadProblemReport}
                    className={cn(
                      "flex shrink-0 items-center gap-1.5 rounded-xl border border-border bg-card px-3.5 py-2 text-xs font-semibold text-foreground hover:bg-muted",
                      FOCUS
                    )}
                  >
                    <Download className="size-3.5" /> Download error report
                  </button>
                </div>
                {!skipProblems && (
                  <div className="mt-3">
                    <Notice tone="warning">
                      Records with issues can&apos;t be imported. Fix them in your file and upload it again, or skip them to
                      continue. Skipped records are kept in the import report.
                    </Notice>
                  </div>
                )}
              </>
            )}
            {validRows.length === 0 && (
              <div className="mt-3">
                <Notice tone="error">There are no valid new records to import.</Notice>
              </div>
            )}
          </Section>

          <Section title="Provisioning options" description="Choose how the valid records become VivaLoops users.">
            <div className="flex flex-col gap-3">
              {(
                [
                  {
                    key: "invite",
                    title: "Send invitations (recommended)",
                    text: `Clerk emails each user an invitation link valid for ${INVITATION_EXPIRY_DAYS} days. The account is created when they accept and set up their own sign-in. No password is created or emailed.`,
                  },
                  {
                    key: "create",
                    title: "Create accounts without sending email",
                    text: "Creates each sign-in account now with no password. Users sign in with their email using the app's existing sign-in options. No email is sent.",
                  },
                ] as const
              ).map((o) => (
                <label
                  key={o.key}
                  className={cn(
                    "flex cursor-pointer items-start gap-3 rounded-xl border p-4",
                    mode === o.key ? "border-primary bg-primary/5" : "border-border"
                  )}
                >
                  <input
                    type="radio"
                    name="provisioning"
                    checked={mode === o.key}
                    onChange={() => setMode(o.key)}
                    className="mt-0.5 accent-[var(--primary)]"
                  />
                  <span>
                    <span className="block text-sm font-semibold text-foreground">{o.title}</span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">{o.text}</span>
                  </span>
                </label>
              ))}
            </div>
            <ul className="mt-4 flex flex-col gap-2 text-sm">
              <li className="flex items-center gap-2.5 text-foreground">
                <input type="checkbox" checked disabled className="size-4 accent-[var(--primary)]" />
                Skip existing users
                <span className="text-xs text-muted-foreground">- always on, so no duplicate account is ever created</span>
              </li>
              <li className="flex items-center gap-2.5 text-muted-foreground">
                <input type="checkbox" checked={false} disabled className="size-4" />
                Invite existing eligible users
                <span className="text-xs">- not supported: they already have an account, and Clerk can&apos;t invite existing accounts</span>
              </li>
              <li className="flex items-center gap-2.5 text-foreground">
                <input type="checkbox" checked={skipProblems} disabled className="size-4 accent-[var(--primary)]" />
                Skip invalid records
                <span className="text-xs text-muted-foreground">- set above</span>
              </li>
            </ul>
          </Section>
        </>
      )}

      {/* Step 6 - Organization & department */}
      {step === 6 && (
        <Section
          title="Assign organization & department"
          description="Apply an organization to every imported user. Departments from your file are kept where recognized."
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5 text-sm font-medium text-foreground">
              Organization
              <select disabled value="" className={selectClass}>
                <option value="">No organizations available</option>
              </select>
            </label>
            <label className="flex flex-col gap-1.5 text-sm font-medium text-foreground">
              Default Department
              <select disabled value="" className={selectClass}>
                <option value="">No departments available</option>
              </select>
            </label>
          </div>
          <div className="mt-4">
            <Notice>
              Organizations and departments don&apos;t exist in VivaLoops yet; they arrive with organization management.
              Imported users are created as individual accounts.
            </Notice>
          </div>
        </Section>
      )}

      {/* Step 7 - Role & plan */}
      {step === 7 && (
        <Section title="Assign role & subscription" description="Apply a default role and subscription plan to every imported user.">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5 text-sm font-medium text-foreground">
              Default Role
              <select disabled value="Candidate" className={selectClass}>
                <option value="Candidate">Candidate</option>
              </select>
            </label>
            <label className="flex flex-col gap-1.5 text-sm font-medium text-foreground">
              Subscription Plan
              <select disabled value="default" className={selectClass}>
                <option value="default">Default plan</option>
              </select>
            </label>
          </div>
          <div className="mt-4">
            <Notice>
              Candidate is the only user role today; administrator access can never be granted through an import. Users
              choose and pay for their plan themselves in Clerk Billing, so a plan can&apos;t be assigned here.
            </Notice>
          </div>
        </Section>
      )}

      {/* Step 8 - Preview */}
      {step === 8 && (
        <Section
          title="Preview users"
          description={`${counts.valid.toLocaleString()} users are ready to import${
            problems.length > 0 ? `; ${problems.length.toLocaleString()} will be skipped` : ""
          }.`}
        >
          <Tiles
            cols={6}
            items={[
              { label: "Total Users", value: counts.total },
              { label: "New Accounts", value: counts.valid, tone: "text-success" },
              { label: "Existing Accounts", value: counts.existing, tone: "text-warning-foreground" },
              { label: "Valid Records", value: counts.valid },
              { label: "Invalid Records", value: counts.invalid, tone: "text-destructive" },
              { label: "Skipped Records", value: problems.length },
            ]}
          />
          <div className="mt-5 overflow-x-auto rounded-xl border border-border">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead>
                <tr className="border-b border-border text-xs font-medium text-muted-foreground">
                  <th className="px-3 py-2">Row</th>
                  <th className="px-3 py-2">Name</th>
                  <th className="px-3 py-2">Email</th>
                  <th className="px-3 py-2">Phone</th>
                  <th className="px-3 py-2">Role</th>
                  <th className="px-3 py-2">Organization</th>
                  <th className="px-3 py-2">Plan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {validRows.slice(0, PREVIEW_LIMIT).map((r) => (
                  <tr key={r.rowNumber}>
                    <td className="px-3 py-2 text-muted-foreground">{r.rowNumber}</td>
                    <td className="px-3 py-2 font-medium text-foreground">{r.fullName}</td>
                    <td className="px-3 py-2 text-foreground/80">{r.email}</td>
                    <td className="px-3 py-2 text-foreground/80">{r.phone || "—"}</td>
                    <td className="px-3 py-2 text-foreground/80">Candidate</td>
                    <td className="px-3 py-2 text-foreground/80">—</td>
                    <td className="px-3 py-2 text-foreground/80">Default</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {validRows.length > PREVIEW_LIMIT && (
            <p className="mt-2 text-xs text-muted-foreground">
              Showing the first {PREVIEW_LIMIT} of {validRows.length.toLocaleString()} records to be processed.
            </p>
          )}
        </Section>
      )}

      {/* Step 9 - Confirm & process */}
      {step === 9 && (
        <Section
          title={job ? "Importing users" : "Confirm import"}
          description={job ? job.fileName : "Review the summary below before importing."}
        >
          {!job ? (
            <>
              <Tiles
                cols={5}
                items={[
                  { label: "Total Records", value: counts.total },
                  { label: "Valid Records", value: counts.valid },
                  { label: "Invalid Records", value: counts.invalid },
                  { label: "Duplicate Records", value: counts.duplicate },
                  { label: "Existing Users", value: counts.existing },
                ]}
              />
              <p className="mt-4 text-sm text-foreground">
                <span className="font-semibold">{counts.valid.toLocaleString()} users</span>{" "}
                {mode === "invite" ? "will receive a Clerk invitation email" : "will get a sign-in account (no email sent)"} as
                individual <span className="font-semibold">Candidate</span> accounts. Invalid, duplicate and existing records
                will be skipped and reported.
              </p>
              {processError && (
                <div className="mt-4">
                  <Notice tone="error">{processError}</Notice>
                </div>
              )}
              <button
                type="button"
                onClick={() => startImport(false)}
                disabled={submitting || counts.valid === 0}
                className={cn(
                  "mt-5 flex items-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground shadow-sm hover:opacity-90 disabled:opacity-60",
                  FOCUS
                )}
              >
                {submitting && <LoaderCircle className="size-4 animate-spin" />}
                {submitting ? "Importing…" : `Confirm & Import ${counts.valid.toLocaleString()} Users`}
              </button>
            </>
          ) : (
            <>
              <div className="flex items-center justify-between text-sm">
                <span className="flex items-center gap-2 font-medium text-foreground">
                  {processing && <LoaderCircle className="size-4 animate-spin text-primary" />}
                  Processed {processedSoFar.toLocaleString()} of {job.totalRecords.toLocaleString()} records
                </span>
                <span className="text-muted-foreground">{jobPct}%</span>
              </div>
              <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-muted">
                <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${jobPct}%` }} />
              </div>
              <div className="mt-5">
                <Tiles
                  items={[
                    { label: "Successfully Processed", value: job.succeeded, tone: "text-success" },
                    { label: job.mode === "create" ? "Accounts Created" : "Invitations Sent", value: job.mode === "create" ? job.accountsCreated : job.invitationsSent },
                    { label: "Existing Users Skipped", value: job.existingRecords },
                    { label: "Failed", value: job.failed, tone: job.failed > 0 ? "text-destructive" : undefined },
                  ]}
                />
              </div>
              <p className="mt-4 text-xs text-muted-foreground">
                Records are processed in small batches. If you leave this page, the import stops safely and can be resumed from
                Bulk Import; no record is provisioned twice.
              </p>
              {processError && (
                <div className="mt-4 flex flex-col gap-3">
                  <Notice tone="error">{processError}</Notice>
                  <button
                    type="button"
                    onClick={() => runProcessing(job.id)}
                    disabled={processing}
                    className={cn(
                      "flex w-fit items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground shadow-sm hover:opacity-90 disabled:opacity-60",
                      FOCUS
                    )}
                  >
                    <RotateCw className="size-3.5" /> Resume import
                  </button>
                </div>
              )}
            </>
          )}
        </Section>
      )}

      {/* Step 10 - Results */}
      {step === 10 && job && (
        <Section title="Import complete">
          <div className="flex flex-col items-center gap-3 text-center">
            <span className="flex size-14 items-center justify-center rounded-full bg-success/15 text-success">
              <CircleCheck className="size-7" />
            </span>
            <p className="text-sm text-muted-foreground">
              Successfully processed <span className="font-semibold text-foreground">{job.succeeded.toLocaleString()}</span> of{" "}
              {job.totalRecords.toLocaleString()} records from {job.fileName}.
            </p>
          </div>
          <div className="mt-6">
            <Tiles
              cols={3}
              items={[
                { label: "Total Records", value: job.totalRecords },
                { label: "Successfully Processed", value: job.succeeded, tone: "text-success" },
                job.mode === "create"
                  ? { label: "Accounts Created", value: job.accountsCreated }
                  : { label: "Invitations Sent", value: job.invitationsSent },
                { label: "Existing Users Skipped", value: job.existingRecords },
                { label: "Invalid Records", value: job.invalidRecords + job.duplicateRecords },
                { label: "Failed Records", value: job.failed, tone: job.failed > 0 ? "text-destructive" : undefined },
              ]}
            />
          </div>
          {job.failed > 0 && (
            <div className="mt-4">
              <Notice tone="warning">
                {job.failed.toLocaleString()} record{job.failed === 1 ? "" : "s"} failed. The error report lists each row and the
                reason; fix them and import those rows again.
              </Notice>
            </div>
          )}
          <div className="mt-6 flex flex-col flex-wrap gap-3 sm:flex-row sm:justify-center">
            <a
              href={`/api/admin/users/import/${job.id}/report?type=errors`}
              className={cn(
                "flex items-center justify-center gap-1.5 rounded-xl border border-border bg-card px-4 py-2.5 text-sm font-semibold text-foreground hover:bg-muted",
                FOCUS
              )}
            >
              <Download className="size-4" /> Download Error Report
            </a>
            <a
              href={`/api/admin/users/import/${job.id}/report?type=summary`}
              className={cn(
                "flex items-center justify-center gap-1.5 rounded-xl border border-border bg-card px-4 py-2.5 text-sm font-semibold text-foreground hover:bg-muted",
                FOCUS
              )}
            >
              <Download className="size-4" /> Download Import Summary
            </a>
            <button
              type="button"
              onClick={resetAll}
              className={cn(
                "rounded-xl border border-border bg-card px-4 py-2.5 text-sm font-semibold text-foreground hover:bg-muted",
                FOCUS
              )}
            >
              Import Another File
            </button>
            <Link
              href={job.mode === "invite" ? "/admin/users/invitations" : "/admin/users"}
              className={cn(
                "rounded-xl border border-border bg-card px-4 py-2.5 text-center text-sm font-semibold text-foreground hover:bg-muted",
                FOCUS
              )}
            >
              View Imported Users
            </Link>
            <Link
              href="/admin/users"
              className={cn(
                "rounded-xl bg-primary px-4 py-2.5 text-center text-sm font-semibold text-primary-foreground shadow-sm hover:opacity-90",
                FOCUS
              )}
            >
              Return to User Management
            </Link>
          </div>
          {job.mode === "invite" && (
            <p className="mt-4 text-center text-xs text-muted-foreground">
              Invited users appear in User Management after they accept their invitation and sign up.
            </p>
          )}
        </Section>
      )}

      {/* Navigation */}
      {step < 9 && (
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => goTo(step - 1)}
            disabled={step === 1}
            className={cn(
              "rounded-xl border border-border bg-card px-5 py-2.5 text-sm font-semibold text-foreground hover:bg-muted disabled:opacity-40",
              FOCUS
            )}
          >
            Back
          </button>
          <button
            type="button"
            onClick={() => canContinue && goTo(step + 1)}
            disabled={!canContinue}
            className={cn(
              "rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground shadow-sm transition-opacity hover:opacity-90 disabled:opacity-40",
              FOCUS
            )}
          >
            Continue
          </button>
        </div>
      )}
      {step === 9 && !job && (
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => goTo(8)}
            disabled={submitting}
            className={cn(
              "rounded-xl border border-border bg-card px-5 py-2.5 text-sm font-semibold text-foreground hover:bg-muted disabled:opacity-40",
              FOCUS
            )}
          >
            Back
          </button>
        </div>
      )}

      {repeatOf && (
        <ConfirmDialog
          title="Import this file again?"
          description={
            <span>
              <span className="font-medium text-foreground">{repeatOf.fileName}</span> with the same contents was already imported
              on {formatDateTime(repeatOf.createdAt)} by {repeatOf.createdBy}. Users that already have an account or a pending
              invitation will be skipped.
            </span>
          }
          confirmLabel="Import again"
          busy={submitting}
          onCancel={() => setRepeatOf(null)}
          onConfirm={() => startImport(true)}
        />
      )}
    </div>
  );
}
