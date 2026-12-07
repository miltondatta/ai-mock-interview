"use client";

import { useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Building2, CalendarClock, CircleDollarSign, Eye, Info, Plus, ReceiptText, RefreshCw, Search, Wallet } from "lucide-react";
import { cn } from "@/lib/utils";
import { StatusBadge } from "../dashboard/OperationalSections";
import { ToastBanner, type Toast } from "../roles/RoleBadges";
import { formatDate } from "../../_lib/format";
import ContractDrawer from "./ContractDrawer";
import ContractForm from "./ContractForm";
import { FOCUS, STATUS_TONE, formatValue, useJson, type Contract, type ContractsResponse } from "./billingClient";

// Enterprise Contracts & Billing (M8) - design `fiercely-shore-3485`.
// Contracts are app records (convex/billing.ts). Payment History and the
// Invoice Directory have no data source: the app stores no payments or
// invoices and Clerk's server API exposes none, so those tabs explain the
// missing dependency instead of showing records.

const TABS = ["Enterprise Contracts", "Payment History", "Invoice Directory"] as const;
type Tab = (typeof TABS)[number];
const DAY = 24 * 60 * 60 * 1000;

function Kpi({ icon: Icon, label, value, hint }: { icon: typeof Wallet; label: string; value: React.ReactNode; hint?: string }) {
  return (
    <div className="rounded-xl border border-border bg-card p-4 shadow-sm">
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <Icon className="size-3.5" /> {label}
      </div>
      <p className="mt-1.5 text-lg font-bold text-foreground">{value}</p>
      {hint && <p className="mt-0.5 text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  );
}

function Unavailable({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 px-6 py-16 text-center">
      <ReceiptText className="size-8 text-muted-foreground/60" />
      <p className="text-sm font-semibold text-foreground">{title}</p>
      <p className="max-w-lg text-xs text-muted-foreground">{children}</p>
    </div>
  );
}

export default function EnterpriseBilling() {
  const router = useRouter();
  const params = useSearchParams();
  const { data, loading, error, reload } = useJson<ContractsResponse>("/api/admin/billing/contracts", "Unable to load enterprise contracts.");
  const [tab, setTab] = useState<Tab>("Enterprise Contracts");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("All");
  const [openId, setOpenId] = useState<string | null>(params.get("contract"));
  const [editing, setEditing] = useState<Contract | null | "new">(null);
  const [toast, setToast] = useState<Toast | null>(null);

  function flash(text: string) {
    setToast({ tone: "success", text });
    setTimeout(() => setToast(null), 3200);
  }

  const contracts = useMemo(() => data?.contracts ?? [], [data]);
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return contracts.filter(
      (c) =>
        (status === "All" || c.status === status) &&
        (!q || [c.organizationName, c.contractNumber, c.name, c.accountOwner ?? ""].some((v) => v.toLowerCase().includes(q)))
    );
  }, [contracts, search, status]);

  const now = Date.now();
  const activeCount = contracts.filter((c) => c.status === "Active").length;
  const renewals = contracts.filter((c) => c.status === "Active" && c.termEnd >= now && c.termEnd - now <= 30 * DAY).length;

  function closeDrawer() {
    setOpenId(null);
    if (params.get("contract")) router.replace("/admin/billing/enterprise");
  }

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Enterprise Contracts &amp; Billing</h1>
          <p className="mt-1 text-sm text-muted-foreground">Enterprise agreements, payment activity and invoices in one place.</p>
        </div>
        {data?.access.canCreateContracts && (
          <button
            type="button"
            onClick={() => setEditing("new")}
            className={cn("flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground shadow-sm hover:opacity-90", FOCUS)}
          >
            <Plus className="size-4" /> Create Contract
          </button>
        )}
      </div>

      <ToastBanner toast={toast} />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Kpi icon={CircleDollarSign} label="Revenue this month" value="Unavailable" hint="No payment records are available" />
        <Kpi icon={Wallet} label="Outstanding balance" value="Unavailable" hint="No invoice records are available" />
        <Kpi icon={Building2} label="Active enterprise contracts" value={data ? activeCount : "—"} />
        <Kpi icon={CalendarClock} label="Renewals due in 30 days" value={data ? renewals : "—"} />
      </div>

      <div className="flex flex-wrap gap-1 rounded-xl border border-border bg-muted/30 p-1">
        {TABS.map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={cn(
              "rounded-lg px-3.5 py-2 text-sm font-semibold transition-colors",
              tab === t ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
              FOCUS
            )}
          >
            {t}
          </button>
        ))}
      </div>

      {tab === "Enterprise Contracts" && (
        <>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by organization, contract ID or owner…"
                className={cn("w-full rounded-xl border border-border bg-card py-2.5 pl-9 pr-3 text-sm text-foreground", FOCUS)}
              />
            </div>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              aria-label="Status"
              className={cn("rounded-xl border border-border bg-card px-3 py-2.5 text-sm text-foreground", FOCUS)}
            >
              {["All", "Pending", "Active", "Expired", "Terminated"].map((s) => (
                <option key={s} value={s}>
                  {s === "All" ? "All statuses" : s}
                </option>
              ))}
            </select>
          </div>
          <div className="rounded-2xl border border-border bg-card shadow-sm">
            {loading && !data ? (
              <div className="flex flex-col gap-3 p-6">
                {Array.from({ length: 3 }).map((_, i) => (
                  <div key={i} className="h-12 w-full animate-pulse rounded-xl bg-muted/60" />
                ))}
              </div>
            ) : error ? (
              <div className="flex flex-col items-center gap-3 p-10 text-center">
                <p className="text-sm text-destructive">{error}</p>
                <button type="button" onClick={() => void reload()} className={cn("flex items-center gap-2 rounded-xl border border-border px-4 py-2 text-sm font-semibold hover:bg-muted", FOCUS)}>
                  <RefreshCw className="size-4" /> Try again
                </button>
              </div>
            ) : filtered.length === 0 ? (
              <div className="flex flex-col items-center gap-2 px-6 py-16 text-center">
                <p className="text-sm font-semibold text-foreground">{contracts.length === 0 ? "No enterprise contracts yet" : "No contracts match your search"}</p>
                <p className="text-xs text-muted-foreground">
                  {contracts.length === 0 ? "Create a contract to record an enterprise customer's agreed terms." : "Try a different search or status."}
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[960px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-border text-xs font-medium text-muted-foreground">
                      <th className="px-4 py-3">Organization</th>
                      <th className="px-3 py-3">Term</th>
                      <th className="px-3 py-3">Seats</th>
                      <th className="px-3 py-3">Contract Value</th>
                      <th className="px-3 py-3">Billing</th>
                      <th className="px-3 py-3">Owner</th>
                      <th className="px-3 py-3">Status</th>
                      <th className="px-3 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {filtered.map((c) => (
                      <tr key={c._id}>
                        <td className="px-4 py-3">
                          <p className="font-semibold text-foreground">{c.organizationName}</p>
                          <p className="text-xs text-muted-foreground">
                            {c.contractNumber} · {c.planName ?? c.planKey ?? "No plan linked"}
                          </p>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 text-foreground/80">
                          {formatDate(c.termStart)} → {formatDate(c.termEnd)}
                          {c.renewalDueSoon && <p className="text-[11px] font-semibold text-warning">Renewal due soon</p>}
                          {c.termEnded && <p className="text-[11px] font-semibold text-warning">Term ended</p>}
                        </td>
                        <td className="px-3 py-3 text-foreground/80">{c.seatCommitment?.toLocaleString() ?? "—"}</td>
                        <td className="px-3 py-3 font-medium text-foreground">{formatValue(c)}</td>
                        <td className="px-3 py-3 text-foreground/80">
                          {[c.billingFrequency, c.paymentTerms].filter(Boolean).join(", ") || "Not recorded"}
                        </td>
                        <td className="px-3 py-3 text-foreground/80">{c.accountOwner ?? "—"}</td>
                        <td className="px-3 py-3">
                          <StatusBadge status={c.status} tone={STATUS_TONE[c.status]} />
                        </td>
                        <td className="px-3 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => setOpenId(c._id)}
                            title="View"
                            aria-label={`View ${c.contractNumber}`}
                            className={cn("inline-flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground", FOCUS)}
                          >
                            <Eye className="size-4" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {tab === "Payment History" && (
        <div className="rounded-2xl border border-border bg-card shadow-sm">
          <Unavailable title="Payment history isn't available">
            VivaLoops doesn&apos;t store payment records, and Clerk Billing&apos;s server API doesn&apos;t expose payments. Individual payments can be reviewed in
            the Clerk Dashboard (Billing). Enterprise payments are collected outside VivaLoops; recording them needs a billing record source, which isn&apos;t
            part of this release.
          </Unavailable>
        </div>
      )}

      {tab === "Invoice Directory" && (
        <div className="rounded-2xl border border-border bg-card shadow-sm">
          <Unavailable title="Invoices aren't available">
            No invoice records exist in VivaLoops, and Clerk Billing&apos;s server API doesn&apos;t provide invoices or statements. Invoices for enterprise contracts
            are issued outside VivaLoops; their contracted value and billing terms are recorded on each contract.
          </Unavailable>
        </div>
      )}

      <div className="flex items-start gap-2 rounded-xl border border-border bg-muted/30 px-4 py-3 text-xs text-muted-foreground">
        <Info className="mt-0.5 size-3.5 shrink-0" />
        <span>
          A contract is the commercial agreement with an enterprise customer — it isn&apos;t a Clerk subscription or a billing record. Seat counts are managed
          separately under Organizations → Seat Allocation.
        </span>
      </div>

      {openId && data && (
        <ContractDrawer
          key={openId}
          contractId={openId}
          access={data.access}
          onClose={closeDrawer}
          onEdit={(c) => setEditing(c)}
          onChanged={(text) => {
            flash(text);
            void reload();
          }}
        />
      )}

      {editing && data && (
        <ContractForm
          contract={editing === "new" ? null : editing}
          lists={data}
          onClose={() => setEditing(null)}
          onSaved={(text, id) => {
            setEditing(null);
            flash(text);
            void reload();
            if (id) {
              setOpenId(null);
              setTimeout(() => setOpenId(id), 0);
            }
          }}
        />
      )}
    </div>
  );
}
