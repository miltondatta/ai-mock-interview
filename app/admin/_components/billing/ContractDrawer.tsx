"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Building2, RefreshCw, TriangleAlert, X } from "lucide-react";
import { cn } from "@/lib/utils";
import ConfirmDialog from "../ConfirmDialog";
import { StatusBadge } from "../dashboard/OperationalSections";
import { formatDate } from "../../_lib/format";
import { FOCUS, STATUS_TONE, formatValue, isoDay, postJson, type BillingAccess, type Contract } from "./billingClient";

// Enterprise contract details (M8): terms, seat alignment with M5, history
// and lifecycle actions (activate, renew, mark expired, terminate).

type Action = "activate" | "expire" | "terminate" | "renew";

function Field({ label, children, wide }: { label: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className={wide ? "col-span-2" : undefined}>
      <p className="text-muted-foreground">{label}</p>
      <p className="mt-0.5 break-words font-semibold text-foreground">{children}</p>
    </div>
  );
}

export default function ContractDrawer({
  contractId,
  access,
  onClose,
  onEdit,
  onChanged,
}: {
  contractId: string;
  access: BillingAccess;
  onClose: () => void;
  onEdit: (c: Contract) => void;
  onChanged: (message: string) => void;
}) {
  const [data, setData] = useState<{ contract: Contract; history: { action: string; summary: string; actor: string; createdAt: number }[] } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [action, setAction] = useState<Action | null>(null);
  const [reason, setReason] = useState("");
  const [newEnd, setNewEnd] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/billing/contracts/${encodeURIComponent(contractId)}`, { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || "Unable to load the contract.");
      setData(json);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to load the contract.");
    } finally {
      setLoading(false);
    }
  }, [contractId]);

  useEffect(() => {
    void load();
  }, [load]);

  function open(a: Action) {
    setAction(a);
    setReason("");
    setNotes("");
    setActionError(null);
    if (a === "renew" && data) {
      const d = new Date(data.contract.termEnd);
      d.setUTCFullYear(d.getUTCFullYear() + 1);
      setNewEnd(isoDay(d.getTime()));
    }
  }

  async function run() {
    if (!data || !action) return;
    if (action === "terminate" && !reason.trim()) {
      setActionError("Enter a reason for terminating the contract.");
      return;
    }
    if (action === "renew" && (!newEnd || newEnd <= isoDay(data.contract.termEnd))) {
      setActionError("The new end date must be after the current end date.");
      return;
    }
    setBusy(true);
    const { res, data: json } = await postJson(
      `/api/admin/billing/contracts/${data.contract._id}`,
      { action, reason, newTermEnd: newEnd, renewalNotes: notes },
      "PATCH"
    );
    setBusy(false);
    if (!res.ok) {
      setActionError(json?.error || "Unable to update the contract.");
      return;
    }
    const verb = { activate: "activated", expire: "marked expired", terminate: "terminated", renew: "renewed" }[action];
    setAction(null);
    onChanged(`${data.contract.contractNumber} ${verb}.`);
    void load();
  }

  const c = data?.contract;
  const editable = c && (c.status === "Pending" || c.status === "Active") && access.canUpdateContracts;
  const seatMismatch = c && c.seatCommitment !== null && (c.seatCapacity === null || c.seatCapacity !== c.seatCommitment);

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-black/30" role="dialog" aria-modal="true" aria-labelledby="contract-drawer-title">
      <button type="button" aria-label="Close" className="absolute inset-0" onClick={onClose} />
      <div className="relative flex h-full w-full max-w-md flex-col overflow-y-auto border-l border-border bg-card shadow-xl">
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <h2 id="contract-drawer-title" className="text-base font-bold text-foreground">
            Contract Details
          </h2>
          <button type="button" onClick={onClose} aria-label="Close" className={cn("flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted", FOCUS)}>
            <X className="size-4" />
          </button>
        </div>

        <div className="flex flex-col gap-5 px-5 py-5">
          {loading && !data ? (
            Array.from({ length: 4 }).map((_, i) => <div key={i} className="h-12 w-full animate-pulse rounded-xl bg-muted/60" />)
          ) : error || !c ? (
            <div className="flex flex-col items-start gap-2">
              <p className="text-sm text-destructive">{error ?? "Contract not found."}</p>
              <button type="button" onClick={() => void load()} className={cn("flex items-center gap-2 rounded-lg border border-border px-3 py-1.5 text-xs font-semibold hover:bg-muted", FOCUS)}>
                <RefreshCw className="size-3.5" /> Try again
              </button>
            </div>
          ) : (
            <>
              <div className="flex items-start gap-3">
                <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-foreground text-background">
                  <Building2 className="size-5" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-foreground">{c.organizationName}</p>
                  <p className="text-xs text-muted-foreground">
                    {c.contractNumber} · {c.name}
                  </p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2">
                    <StatusBadge status={c.status} tone={STATUS_TONE[c.status]} />
                    {c.termEnded && <span className="text-[11px] font-semibold text-warning">Term ended — mark expired or renew</span>}
                    {c.renewalDueSoon && <span className="text-[11px] font-semibold text-warning">Renewal due within 30 days</span>}
                  </div>
                </div>
              </div>

              {c.description && <p className="text-xs text-foreground/80">{c.description}</p>}

              <div className="grid grid-cols-2 gap-3 rounded-xl border border-border bg-muted/20 p-4 text-xs">
                <Field label="Contracted Plan">{c.planName ?? c.planKey ?? "No plan linked"}</Field>
                <Field label="Contract Value">{formatValue(c)}</Field>
                <Field label="Term Start">{formatDate(c.termStart)}</Field>
                <Field label="Term End">{formatDate(c.termEnd)}</Field>
                <Field label="Billing Frequency">{c.billingFrequency ?? "Not recorded"}</Field>
                <Field label="Payment Terms">{c.paymentTerms ?? "Not recorded"}</Field>
                <Field label="Renewal">
                  {c.autoRenew ? "Automatic" : "Manual"}
                  {c.renewalNoticeDays !== null ? ` · ${c.renewalNoticeDays}-day notice` : ""}
                  {c.renewalCount > 0 ? ` · renewed ${c.renewalCount}×` : ""}
                </Field>
                <Field label="Account Owner">{c.accountOwner ?? "—"}</Field>
                <Field label="Customer Contact" wide>
                  {[c.customerContactName, c.customerContactEmail].filter(Boolean).join(" · ") || "—"}
                </Field>
                {c.renewalNotes && <Field label="Renewal Notes" wide>{c.renewalNotes}</Field>}
                {c.endReason && <Field label="End Reason" wide>{c.endReason}</Field>}
                {c.notes && <Field label="Internal Notes" wide>{c.notes}</Field>}
              </div>

              <div>
                <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-muted-foreground">Seats</h3>
                <div className="grid grid-cols-3 gap-3 rounded-xl border border-border p-3 text-xs">
                  <Field label="Committed">{c.seatCommitment?.toLocaleString() ?? "—"}</Field>
                  <Field label="Capacity">{c.seatCapacity?.toLocaleString() ?? "Not configured"}</Field>
                  <Field label="Assigned">{c.seatsAssigned.toLocaleString()}</Field>
                </div>
                {seatMismatch && (
                  <p className="mt-2 flex items-start gap-1.5 text-[11px] text-warning">
                    <TriangleAlert className="mt-0.5 size-3 shrink-0" />
                    The seat commitment differs from the organization&apos;s seat capacity. Capacity is managed in Seat Allocation and isn&apos;t changed by contracts.
                  </p>
                )}
                <Link
                  href={`/admin/organizations/seats?org=${encodeURIComponent(c.organizationId)}`}
                  className={cn("mt-2 inline-block text-xs font-semibold text-primary hover:underline", FOCUS)}
                >
                  Open Seat Allocation
                </Link>
              </div>

              {(editable || access.canManageContracts) && (c.status === "Pending" || c.status === "Active") && (
                <div>
                  <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-muted-foreground">Contract Management</h3>
                  <div className="flex flex-wrap gap-2">
                    {editable && (
                      <button type="button" onClick={() => onEdit(c)} className={cn("rounded-lg border border-border bg-card px-3.5 py-2 text-xs font-semibold text-foreground hover:bg-muted", FOCUS)}>
                        Edit
                      </button>
                    )}
                    {access.canManageContracts && c.status === "Pending" && (
                      <button type="button" onClick={() => open("activate")} className={cn("rounded-lg bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground hover:opacity-90", FOCUS)}>
                        Activate
                      </button>
                    )}
                    {access.canManageContracts && c.status === "Active" && (
                      <button type="button" onClick={() => open("renew")} className={cn("rounded-lg bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground hover:opacity-90", FOCUS)}>
                        Record Renewal
                      </button>
                    )}
                    {access.canManageContracts && c.status === "Active" && c.termEnded && (
                      <button type="button" onClick={() => open("expire")} className={cn("rounded-lg border border-border bg-card px-3.5 py-2 text-xs font-semibold text-foreground hover:bg-muted", FOCUS)}>
                        Mark Expired
                      </button>
                    )}
                    {access.canManageContracts && (
                      <button
                        type="button"
                        onClick={() => open("terminate")}
                        className={cn("rounded-lg border border-destructive/30 bg-destructive/5 px-3.5 py-2 text-xs font-semibold text-destructive hover:bg-destructive/10", FOCUS)}
                      >
                        Terminate
                      </button>
                    )}
                  </div>
                </div>
              )}

              <div>
                <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-muted-foreground">History</h3>
                {data!.history.length === 0 ? (
                  <p className="text-xs text-muted-foreground">No history recorded.</p>
                ) : (
                  <ol className="flex flex-col gap-3 border-l border-border pl-4">
                    {data!.history.map((h, i) => (
                      <li key={i} className="relative text-xs">
                        <span className="absolute -left-[21px] top-1 size-2 rounded-full bg-primary" aria-hidden="true" />
                        <p className="font-medium text-foreground">{h.summary}</p>
                        <p className="text-muted-foreground">
                          {formatDate(h.createdAt)} · by {h.actor}
                        </p>
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {action && c && (
        <ConfirmDialog
          title={
            action === "activate"
              ? "Activate this contract?"
              : action === "renew"
                ? "Record a renewal?"
                : action === "expire"
                  ? "Mark this contract expired?"
                  : "Terminate this contract?"
          }
          description={
            <div className="flex flex-col gap-3">
              <span>
                {action === "activate" &&
                  `${c.contractNumber} becomes the active contract for ${c.organizationName}.${c.planKey ? " Seat holders receive the contracted plan's entitlements immediately." : ""}`}
                {action === "renew" && `Extend ${c.contractNumber} beyond ${formatDate(c.termEnd)}. Billing isn't changed — record renewed terms in the contract.`}
                {action === "expire" && `${c.contractNumber}'s term ended on ${formatDate(c.termEnd)}. Seat holders lose the contracted plan's entitlements.`}
                {action === "terminate" && `${c.contractNumber} ends now, before its term end. Seat holders lose the contracted plan's entitlements.`}
              </span>
              {action === "renew" && (
                <>
                  <label className="flex flex-col gap-1 text-xs font-medium text-foreground">
                    New term end
                    <input type="date" value={newEnd} onChange={(e) => setNewEnd(e.target.value)} className={cn("rounded-lg border border-border bg-card px-2.5 py-2 text-sm", FOCUS)} />
                  </label>
                  <label className="flex flex-col gap-1 text-xs font-medium text-foreground">
                    Renewal notes
                    <textarea rows={2} maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} className={cn("rounded-lg border border-border bg-card px-2.5 py-2 text-sm", FOCUS)} />
                  </label>
                </>
              )}
              {action === "terminate" && (
                <label className="flex flex-col gap-1 text-xs font-medium text-foreground">
                  Reason
                  <textarea rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} className={cn("rounded-lg border border-border bg-card px-2.5 py-2 text-sm", FOCUS)} />
                </label>
              )}
              {actionError && <span className="text-xs font-medium text-destructive">{actionError}</span>}
            </div>
          }
          tone={action === "terminate" || action === "expire" ? "destructive" : "default"}
          confirmLabel={{ activate: "Activate", renew: "Record renewal", expire: "Mark expired", terminate: "Terminate" }[action]}
          busy={busy}
          onCancel={() => setAction(null)}
          onConfirm={() => void run()}
        />
      )}
    </div>
  );
}
