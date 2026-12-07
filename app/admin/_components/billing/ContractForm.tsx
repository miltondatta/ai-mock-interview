"use client";

import { useState } from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import { BILLING_FREQUENCIES, FOCUS, VALUE_PERIODS, isoDay, postJson, type Contract, type ContractsResponse } from "./billingClient";

// Create / Edit enterprise contract (M8). The approved design has no contract
// form, so this dialog follows the admin panel's existing form conventions
// (sections, labels, inline validation, primary/secondary buttons).

type Form = {
  organizationId: string;
  name: string;
  description: string;
  planKey: string;
  termStart: string;
  termEnd: string;
  seatCommitment: string;
  contractValue: string;
  currency: string;
  valuePeriod: string;
  billingFrequency: string;
  paymentTerms: string;
  autoRenew: boolean;
  renewalNoticeDays: string;
  accountOwner: string;
  customerContactName: string;
  customerContactEmail: string;
  notes: string;
};

function formFrom(c: Contract | null): Form {
  return {
    organizationId: c?.organizationId ?? "",
    name: c?.name ?? "",
    description: c?.description ?? "",
    planKey: c?.planKey ?? "",
    termStart: isoDay(c?.termStart),
    termEnd: isoDay(c?.termEnd),
    seatCommitment: c?.seatCommitment ? String(c.seatCommitment) : "",
    contractValue: c && c.contractValueMinor !== null ? String(c.contractValueMinor / 100) : "",
    currency: c?.currency ?? "USD",
    valuePeriod: c?.valuePeriod ?? "Annual",
    billingFrequency: c?.billingFrequency ?? "",
    paymentTerms: c?.paymentTerms ?? "",
    autoRenew: c?.autoRenew ?? false,
    renewalNoticeDays: c?.renewalNoticeDays !== null && c?.renewalNoticeDays !== undefined ? String(c.renewalNoticeDays) : "",
    accountOwner: c?.accountOwner ?? "",
    customerContactName: c?.customerContactName ?? "",
    customerContactEmail: c?.customerContactEmail ?? "",
    notes: c?.notes ?? "",
  };
}

const field = "rounded-xl border bg-card px-3.5 py-2.5 text-sm text-foreground disabled:cursor-not-allowed disabled:bg-muted/40 disabled:text-muted-foreground";
const label = "flex flex-col gap-1.5 text-sm font-medium text-foreground";

export default function ContractForm({
  contract,
  lists,
  onClose,
  onSaved,
}: {
  contract: Contract | null;
  lists: ContractsResponse;
  onClose: () => void;
  onSaved: (message: string, contractId?: string) => void;
}) {
  const [form, setForm] = useState<Form>(() => formFrom(contract));
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [serverFields, setServerFields] = useState<Record<string, string>>({});
  const canSeeValue = lists.access.canViewBilling;
  const orgLocked = contract?.status === "Active";

  function set<K extends keyof Form>(k: K, v: Form[K]) {
    setForm((f) => ({ ...f, [k]: v }));
    setServerFields((e) => ({ ...e, [k]: "" }));
  }

  const errors: Record<string, string | undefined> = {
    organizationId: !form.organizationId ? "Select an organization." : undefined,
    name: !form.name.trim() ? "Contract name is required." : undefined,
    termStart: !form.termStart ? "Enter a start date." : undefined,
    termEnd: !form.termEnd ? "Enter an end date." : form.termStart && form.termEnd <= form.termStart ? "The end date must be after the start date." : undefined,
    seatCommitment: form.seatCommitment && !/^\d+$/.test(form.seatCommitment) ? "Enter a whole number of seats." : undefined,
    contractValue: form.contractValue && !/^\d+(\.\d{1,2})?$/.test(form.contractValue.replace(/,/g, "")) ? "Enter an amount, e.g. 94500 or 94500.00." : undefined,
    customerContactEmail:
      form.customerContactEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.customerContactEmail) ? "Enter a valid email address." : undefined,
  };
  const err = (k: string) => (submitted ? errors[k] : undefined) || serverFields[k] || undefined;

  const org = lists.organizations.find((o) => o._id === form.organizationId);
  const seatNum = form.seatCommitment ? Number(form.seatCommitment) : null;
  const seatWarning =
    org && seatNum && org.seatCapacity !== null && org.seatCapacity < seatNum
      ? `${org.name} has a seat capacity of ${org.seatCapacity}. Update it in Organizations → Seat Allocation if the commitment should apply.`
      : org && seatNum && org.seatCapacity === null
        ? `${org.name} has no seat capacity configured yet (Organizations → Seat Allocation).`
        : null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitted(true);
    if (Object.values(errors).some(Boolean)) return;
    setBusy(true);
    setServerError(null);
    const body = {
      ...form,
      contractValue: canSeeValue ? form.contractValue.replace(/,/g, "") : "",
      currency: form.currency.toUpperCase(),
    };
    const { res, data } = contract
      ? await postJson(`/api/admin/billing/contracts/${contract._id}`, { action: "update", ...body }, "PATCH")
      : await postJson("/api/admin/billing/contracts", body);
    setBusy(false);
    if (!res.ok) {
      setServerFields((data?.fieldErrors as Record<string, string>) ?? {});
      setServerError(data?.error || "Unable to save the contract.");
      return;
    }
    onSaved(contract ? `${contract.contractNumber} updated.` : `${data.contractNumber} created as Pending.`, contract?._id ?? data.contractId);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-labelledby="contract-form-title">
      <button type="button" aria-label="Close" className="absolute inset-0" onClick={busy ? undefined : onClose} />
      <form
        onSubmit={submit}
        noValidate
        className="relative flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-xl"
      >
        <div className="flex items-center justify-between border-b border-border px-6 py-4">
          <div>
            <h2 id="contract-form-title" className="text-base font-bold text-foreground">
              {contract ? `Edit ${contract.contractNumber}` : "Create Contract"}
            </h2>
            <p className="text-xs text-muted-foreground">Record the commercial terms agreed with an enterprise customer.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className={cn("flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted", FOCUS)}>
            <X className="size-4" />
          </button>
        </div>

        <div className="flex flex-col gap-6 overflow-y-auto px-6 py-5">
          {serverError && <p className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-2.5 text-sm font-medium text-destructive">{serverError}</p>}

          <section className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <h3 className="text-sm font-bold text-foreground sm:col-span-2">Contract</h3>
            <label className={label}>
              <span>
                Organization <span className="text-destructive">*</span>
              </span>
              <select
                value={form.organizationId}
                disabled={orgLocked}
                onChange={(e) => {
                  const o = lists.organizations.find((x) => x._id === e.target.value);
                  setForm((f) => ({
                    ...f,
                    organizationId: e.target.value,
                    customerContactName: f.customerContactName || o?.contactName || "",
                    customerContactEmail: f.customerContactEmail || o?.contactEmail || "",
                  }));
                }}
                className={cn(field, err("organizationId") ? "border-destructive" : "border-border", FOCUS)}
              >
                <option value="">Select an organization</option>
                {lists.organizations.map((o) => (
                  <option key={o._id} value={o._id}>
                    {o.name}
                    {o.status !== "Active" ? ` (${o.status})` : ""}
                  </option>
                ))}
              </select>
              {err("organizationId") && <span className="text-xs font-normal text-destructive">{err("organizationId")}</span>}
            </label>
            <label className={label}>
              Contracted Plan
              <select value={form.planKey} onChange={(e) => set("planKey", e.target.value)} className={cn(field, err("planKey") ? "border-destructive" : "border-border", FOCUS)}>
                <option value="">No plan linked</option>
                {lists.planOptions.map((p) => (
                  <option key={`${p.source}:${p.planKey}`} value={p.planKey}>
                    {p.name}
                    {p.source === "custom" ? " (custom)" : " (Clerk)"}
                    {p.status !== "Active" ? ` – ${p.status}` : ""}
                  </option>
                ))}
              </select>
              <span className="text-xs font-normal text-muted-foreground">Seat holders get this plan&apos;s entitlements while the contract is active.</span>
              {err("planKey") && <span className="text-xs font-normal text-destructive">{err("planKey")}</span>}
            </label>
            <label className={cn(label, "sm:col-span-2")}>
              <span>
                Contract Name <span className="text-destructive">*</span>
              </span>
              <input value={form.name} maxLength={120} onChange={(e) => set("name", e.target.value)} className={cn(field, err("name") ? "border-destructive" : "border-border", FOCUS)} />
              {err("name") && <span className="text-xs font-normal text-destructive">{err("name")}</span>}
            </label>
            <label className={cn(label, "sm:col-span-2")}>
              Description
              <textarea rows={2} maxLength={1000} value={form.description} onChange={(e) => set("description", e.target.value)} className={cn(field, "border-border", FOCUS)} />
            </label>
            <label className={label}>
              <span>
                Term Start <span className="text-destructive">*</span>
              </span>
              <input type="date" value={form.termStart} onChange={(e) => set("termStart", e.target.value)} className={cn(field, err("termStart") ? "border-destructive" : "border-border", FOCUS)} />
              {err("termStart") && <span className="text-xs font-normal text-destructive">{err("termStart")}</span>}
            </label>
            <label className={label}>
              <span>
                Term End <span className="text-destructive">*</span>
              </span>
              <input type="date" value={form.termEnd} onChange={(e) => set("termEnd", e.target.value)} className={cn(field, err("termEnd") ? "border-destructive" : "border-border", FOCUS)} />
              {err("termEnd") && <span className="text-xs font-normal text-destructive">{err("termEnd")}</span>}
            </label>
            <label className={label}>
              Seat Commitment
              <input
                inputMode="numeric"
                value={form.seatCommitment}
                onChange={(e) => set("seatCommitment", e.target.value.replace(/[^\d]/g, ""))}
                className={cn(field, err("seatCommitment") ? "border-destructive" : "border-border", FOCUS)}
              />
              {err("seatCommitment") && <span className="text-xs font-normal text-destructive">{err("seatCommitment")}</span>}
              {seatWarning && <span className="text-xs font-normal text-warning">{seatWarning}</span>}
            </label>
            <label className={label}>
              Account Owner
              <input value={form.accountOwner} maxLength={120} placeholder="e.g. Enterprise Sales — M. Reyes" onChange={(e) => set("accountOwner", e.target.value)} className={cn(field, "border-border", FOCUS)} />
            </label>
          </section>

          <section className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <h3 className="text-sm font-bold text-foreground sm:col-span-2">Commercial Terms</h3>
            {canSeeValue ? (
              <>
                <label className={label}>
                  Contract Value
                  <input
                    inputMode="decimal"
                    value={form.contractValue}
                    placeholder="Not recorded"
                    onChange={(e) => set("contractValue", e.target.value)}
                    className={cn(field, err("contractValue") ? "border-destructive" : "border-border", FOCUS)}
                  />
                  {err("contractValue") && <span className="text-xs font-normal text-destructive">{err("contractValue")}</span>}
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <label className={label}>
                    Currency
                    <input value={form.currency} maxLength={3} onChange={(e) => set("currency", e.target.value.toUpperCase())} className={cn(field, err("currency") ? "border-destructive" : "border-border", FOCUS)} />
                  </label>
                  <label className={label}>
                    Value Period
                    <select value={form.valuePeriod} onChange={(e) => set("valuePeriod", e.target.value)} className={cn(field, "border-border", FOCUS)}>
                      {VALUE_PERIODS.map((v) => (
                        <option key={v}>{v}</option>
                      ))}
                    </select>
                  </label>
                </div>
              </>
            ) : (
              <p className="text-xs text-muted-foreground sm:col-span-2">Contract values are only visible to administrators with the billing.view permission.</p>
            )}
            <label className={label}>
              Billing Frequency
              <select value={form.billingFrequency} onChange={(e) => set("billingFrequency", e.target.value)} className={cn(field, "border-border", FOCUS)}>
                <option value="">Not recorded</option>
                {BILLING_FREQUENCIES.map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </label>
            <label className={label}>
              Payment Terms
              <input value={form.paymentTerms} maxLength={80} placeholder="e.g. Net 30, invoiced" onChange={(e) => set("paymentTerms", e.target.value)} className={cn(field, "border-border", FOCUS)} />
            </label>
            <label className={label}>
              Renewal Notice (days)
              <input
                inputMode="numeric"
                value={form.renewalNoticeDays}
                onChange={(e) => set("renewalNoticeDays", e.target.value.replace(/[^\d]/g, ""))}
                className={cn(field, err("renewalNoticeDays") ? "border-destructive" : "border-border", FOCUS)}
              />
            </label>
            <label className="flex items-center gap-2 self-end pb-2.5 text-sm font-medium text-foreground">
              <input type="checkbox" checked={form.autoRenew} onChange={(e) => set("autoRenew", e.target.checked)} className="size-4 rounded border-border accent-[var(--primary)]" />
              Renews automatically (recorded term)
            </label>
          </section>

          <section className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <h3 className="text-sm font-bold text-foreground sm:col-span-2">Customer Contact</h3>
            <label className={label}>
              Contact Name
              <input value={form.customerContactName} maxLength={120} onChange={(e) => set("customerContactName", e.target.value)} className={cn(field, "border-border", FOCUS)} />
            </label>
            <label className={label}>
              Contact Email
              <input
                type="email"
                value={form.customerContactEmail}
                maxLength={200}
                onChange={(e) => set("customerContactEmail", e.target.value)}
                className={cn(field, err("customerContactEmail") ? "border-destructive" : "border-border", FOCUS)}
              />
              {err("customerContactEmail") && <span className="text-xs font-normal text-destructive">{err("customerContactEmail")}</span>}
            </label>
            <label className={cn(label, "sm:col-span-2")}>
              Internal Notes
              <textarea rows={2} maxLength={2000} value={form.notes} onChange={(e) => set("notes", e.target.value)} className={cn(field, "border-border", FOCUS)} />
            </label>
          </section>
        </div>

        <div className="flex justify-end gap-3 border-t border-border px-6 py-4">
          <button type="button" onClick={onClose} disabled={busy} className={cn("rounded-xl border border-border bg-card px-5 py-2.5 text-sm font-semibold text-foreground hover:bg-muted", FOCUS)}>
            Cancel
          </button>
          <button type="submit" disabled={busy} className={cn("rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground shadow-sm hover:opacity-90 disabled:opacity-60", FOCUS)}>
            {busy ? "Saving…" : contract ? "Save Changes" : "Create Contract"}
          </button>
        </div>
      </form>
    </div>
  );
}
