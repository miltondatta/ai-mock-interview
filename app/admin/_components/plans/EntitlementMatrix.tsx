"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Building2, Check, Pencil, Plus, RefreshCw, Save, TriangleAlert } from "lucide-react";
import { cn } from "@/lib/utils";
import ConfirmDialog from "../ConfirmDialog";
import { ToastBanner, type Toast } from "../roles/RoleBadges";
import { formatDate } from "../../_lib/format";
import { ENTITLEMENT_FEATURES, describeEntitlement, type EntitlementValue } from "@/convex/entitlementCatalog";
import { EntitlementCell, EntitlementValueControl, entitlementErrors, fullEntitlements, toPayload, unrestrictedValue } from "./EntitlementControls";
import { FOCUS, postJson, usePlans } from "./planClient";

// Feature Entitlement Matrix (M7) - design `daringly-dusk-5867`.

type Draft = Record<string, Record<string, EntitlementValue>>; // planKey -> feature -> value

export default function EntitlementMatrix() {
  const router = useRouter();
  const { data, loading, error, reload } = usePlans();
  const plans = useMemo(() => (data?.plans ?? []).filter((p) => !p.missingInClerk), [data]);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Draft>({});
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);

  function flash(t: Toast) {
    setToast(t);
    setTimeout(() => setToast(null), 3200);
  }

  function startEdit() {
    setDraft(Object.fromEntries(plans.map((p) => [p.key, fullEntitlements(p.entitlements)])));
    setEditing(true);
  }

  function setCell(planKey: string, featureId: string, v: EntitlementValue) {
    setDraft((d) => ({ ...d, [planKey]: { ...d[planKey], [featureId]: v } }));
  }

  // Only plans whose entitlements actually change are sent.
  const changed = useMemo(() => {
    if (!editing) return [];
    // An unconfigured plan stays unconfigured unless a value is changed.
    return plans.filter(
      (p) => JSON.stringify(toPayload(draft[p.key] ?? {})) !== JSON.stringify(toPayload(fullEntitlements(p.entitlements)))
    );
  }, [editing, plans, draft]);

  const invalid = useMemo(
    () => (editing ? plans.some((p) => Object.keys(entitlementErrors(draft[p.key] ?? {})).length > 0) : false),
    [editing, plans, draft]
  );

  function requestSave() {
    if (invalid) {
      flash({ tone: "error", text: "Select at least one option for every enabled option-type feature." });
      return;
    }
    if (changed.length === 0) {
      setEditing(false);
      flash({ tone: "success", text: "No entitlement changes to save." });
      return;
    }
    setConfirm(true);
  }

  async function save() {
    setBusy(true);
    const { res, data: json } = await postJson(
      "/api/admin/subscription-plans/entitlements",
      { plans: changed.map((p) => ({ planKey: p.key, entitlements: toPayload(draft[p.key]) })) },
      "PUT"
    );
    setBusy(false);
    setConfirm(false);
    if (res.status === 401) {
      router.replace("/admin/login");
      return;
    }
    if (!res.ok) {
      flash({ tone: "error", text: json?.error || "Unable to save entitlements." });
      return;
    }
    setEditing(false);
    flash({ tone: "success", text: "Entitlement matrix updated." });
    void reload();
  }

  const enterprise = plans.filter((p) => p.source === "custom" && p.planType === "Enterprise");

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Feature Entitlement Matrix</h1>
          <p className="mt-1 text-sm text-muted-foreground">Compare and configure what each plan unlocks, feature by feature.</p>
        </div>
        {editing ? (
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setEditing(false)}
              className={cn("rounded-xl border border-border bg-card px-4 py-2.5 text-sm font-semibold text-foreground hover:bg-muted", FOCUS)}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={requestSave}
              className={cn("flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground shadow-sm hover:opacity-90", FOCUS)}
            >
              <Save className="size-4" /> Save Changes
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={startEdit}
            disabled={plans.length === 0}
            className={cn(
              "flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground shadow-sm hover:opacity-90 disabled:opacity-50",
              FOCUS
            )}
          >
            <Pencil className="size-4" /> Edit Entitlements
          </button>
        )}
      </div>

      <ToastBanner toast={toast} />
      {data?.clerkError && (
        <div className="flex items-center gap-2 rounded-xl border border-warning/30 bg-warning/10 px-4 py-2.5 text-sm font-medium text-warning">
          <TriangleAlert className="size-4 shrink-0" /> {data.clerkError}
        </div>
      )}

      <div className="rounded-2xl border border-border bg-card shadow-sm">
        {loading && !data ? (
          <div className="flex flex-col gap-3 p-6">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="h-10 w-full animate-pulse rounded-xl bg-muted/60" />
            ))}
          </div>
        ) : error ? (
          <div className="flex flex-col items-center gap-3 p-10 text-center">
            <p className="text-sm text-destructive">{error}</p>
            <button
              type="button"
              onClick={() => void reload()}
              className={cn("flex items-center gap-2 rounded-xl border border-border bg-card px-4 py-2 text-sm font-semibold hover:bg-muted", FOCUS)}
            >
              <RefreshCw className="size-4" /> Try again
            </button>
          </div>
        ) : plans.length === 0 ? (
          <p className="p-10 text-center text-sm text-muted-foreground">No plans to compare yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead>
                <tr className="border-b border-border text-xs font-medium text-muted-foreground">
                  <th className="px-4 py-3">Feature</th>
                  {plans.map((p) => (
                    <th key={p.key} className="px-3 py-3">
                      {p.name}
                      {!p.configured && <span className="block text-[10px] font-normal">not configured</span>}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {ENTITLEMENT_FEATURES.map((f) => (
                  <tr key={f.id}>
                    <td className="px-4 py-3 font-medium text-foreground">
                      {f.name}
                      {!f.enforced && <span className="block text-[11px] font-normal text-muted-foreground">Not enforced yet</span>}
                    </td>
                    {plans.map((p) => {
                      const stored = p.entitlements.find((e) => e.feature === f.id);
                      if (!editing) {
                        return (
                          <td key={p.key} className="px-3 py-3 align-top">
                            <EntitlementCell feature={f} value={p.configured ? stored ?? undefined : undefined} />
                          </td>
                        );
                      }
                      const v = draft[p.key]?.[f.id] ?? unrestrictedValue(f);
                      return (
                        <td key={p.key} className="px-3 py-3 align-top">
                          <div className="flex flex-col gap-1.5">
                            <label className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
                              <input
                                type="checkbox"
                                checked={v.enabled}
                                onChange={(e) => setCell(p.key, f.id, { ...v, enabled: e.target.checked })}
                                className="size-3.5 rounded border-border accent-[var(--primary)]"
                              />
                              Enabled
                            </label>
                            {v.enabled && f.kind !== "boolean" && (
                              <EntitlementValueControl feature={f} value={v} compact onChange={(nv) => setCell(p.key, f.id, nv)} />
                            )}
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <section className="rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6">
        <div className="mb-1 flex items-center justify-between gap-3">
          <h2 className="text-sm font-bold text-foreground">Enterprise Custom Entitlements</h2>
          <Link
            href="/admin/subscription/new"
            className={cn("flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-muted", FOCUS)}
          >
            <Plus className="size-3.5" /> Add Custom Entitlement Package
          </Link>
        </div>
        <p className="mb-4 text-xs text-muted-foreground">
          Enterprise entitlements are negotiated per customer. Each package below is a custom Enterprise plan defined in the app; it applies to an organization
          through an enterprise contract (Subscriptions &amp; Billing → Enterprise Contracts).
        </p>
        {enterprise.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">No custom Enterprise packages yet.</p>
        ) : (
          <div className="flex flex-col gap-3">
            {enterprise.map((p) => {
              const notes = ENTITLEMENT_FEATURES.flatMap((f) => {
                const e = p.entitlements.find((x) => x.feature === f.id);
                return e?.enabled ? [`${f.name}: ${describeEntitlement(f, e)}`] : [];
              });
              return (
                <div key={p.key} className="flex flex-col gap-3 rounded-xl border border-border bg-muted/20 p-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className="flex gap-3">
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-foreground text-background">
                      <Building2 className="size-5" />
                    </span>
                    <div>
                      <p className="text-sm font-semibold text-foreground">{p.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {p.seatLimit ? `${p.seatLimit.toLocaleString()} seats` : "No seat limit"} · {p.status} · last updated {formatDate(p.updatedAt)}
                      </p>
                      <ul className="mt-2 grid grid-cols-1 gap-x-6 gap-y-1 text-xs text-foreground/80 sm:grid-cols-2">
                        {notes.map((n) => (
                          <li key={n} className="flex items-center gap-1.5">
                            <Check className="size-3 text-success" /> {n}
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                  <Link
                    href={`/admin/subscription/${encodeURIComponent(p.key)}/edit`}
                    className={cn("shrink-0 rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-muted", FOCUS)}
                  >
                    Edit
                  </Link>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <div className="rounded-xl border border-border bg-muted/30 px-4 py-3 text-xs text-muted-foreground">
        Entitlements configured here govern feature access and usage limits only — they are independent of RBAC permissions (Roles &amp; Permissions)
        and of per-organization seat counts (Organizations → Seat Allocation). Plans marked &quot;not configured&quot; have no restrictions.
      </div>

      {confirm && (
        <ConfirmDialog
          title="Save entitlement changes?"
          description={`This updates feature access and usage limits for ${changed.length} plan${changed.length === 1 ? "" : "s"} (${changed
            .map((p) => p.name)
            .join(", ")}). Existing subscribers will see the new entitlements immediately.`}
          confirmLabel="Save changes"
          busy={busy}
          onCancel={() => setConfirm(false)}
          onConfirm={() => void save()}
        />
      )}
    </div>
  );
}
