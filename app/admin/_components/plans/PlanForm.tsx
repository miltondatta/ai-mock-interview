"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CircleCheck, ExternalLink, RefreshCw } from "lucide-react";
import { cn } from "@/lib/utils";
import ConfirmDialog from "../ConfirmDialog";
import { ToastBanner, type Toast } from "../roles/RoleBadges";
import {
  ENTITLEMENT_FEATURES,
  PLAN_TYPES,
  TARGET_CUSTOMERS,
  type EntitlementValue,
} from "@/convex/entitlementCatalog";
import { EntitlementValueControl, entitlementErrors, fullEntitlements, toPayload, unrestrictedValue } from "./EntitlementControls";
import { FOCUS, postJson, priceLabel, usePlans, type AdminPlan } from "./planClient";

// Create / Edit Plan (M7) - design `fancy-castle-8124`.
//   create      : a custom plan defined in the app (not billed through Clerk)
//   edit custom : every field
//   edit Clerk  : name, description, prices, billing cycle and visibility are
//                 read-only (managed in Clerk); classification, seat limit
//                 and entitlements are saved in the app.
//   view        : read-only (?view=1)

type Mode = "create" | "edit";

const field = "rounded-xl border bg-card px-3.5 py-2.5 text-sm text-foreground disabled:cursor-not-allowed disabled:bg-muted/40 disabled:text-muted-foreground";
const label = "flex flex-col gap-1.5 text-sm font-medium text-foreground";

function slugify(s: string) {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 50);
}

type Form = {
  name: string;
  planKey: string;
  description: string;
  planType: string;
  status: string;
  targetCustomer: string;
  seatLimit: string;
  features: Record<string, EntitlementValue>;
};

function formFrom(plan: AdminPlan | null): Form {
  if (!plan) {
    return {
      name: "",
      planKey: "",
      description: "",
      planType: "Enterprise",
      status: "Active",
      targetCustomer: "Enterprise",
      seatLimit: "",
      features: fullEntitlements([]),
    };
  }
  return {
    name: plan.name,
    planKey: plan.key,
    description: plan.description,
    planType: plan.planType,
    status: plan.status,
    targetCustomer: plan.targetCustomer,
    seatLimit: plan.seatLimit ? String(plan.seatLimit) : "",
    features: fullEntitlements(plan.entitlements),
  };
}

export default function PlanForm({ mode, planKey, viewOnly = false }: { mode: Mode; planKey?: string; viewOnly?: boolean }) {
  const router = useRouter();
  const { data, loading, error, reload } = usePlans();
  const plan = useMemo(() => (mode === "edit" ? data?.plans.find((p) => p.key === planKey) ?? null : null), [data, mode, planKey]);
  const [form, setForm] = useState<Form>(() => formFrom(null));
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const [keyTouched, setKeyTouched] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (plan && loadedFor !== plan.key) {
      setForm(formFrom(plan));
      setLoadedFor(plan.key);
    }
  }, [plan, loadedFor]);

  const isClerk = plan?.source === "clerk";
  const readOnly = viewOnly || !!plan?.missingInClerk;
  const providerLocked = readOnly || isClerk; // Clerk-managed fields

  function set<K extends keyof Form>(k: K, v: Form[K]) {
    setForm((f) => ({ ...f, [k]: v }));
    setServerErrors((e) => ({ ...e, [k]: "" }));
  }
  function setFeature(id: string, v: EntitlementValue) {
    setForm((f) => ({ ...f, features: { ...f.features, [id]: v } }));
  }

  const seatLimitNum = form.seatLimit.trim() === "" ? null : Number(form.seatLimit);
  const errors: Record<string, string | undefined> = {
    name: !isClerk && !form.name.trim() ? "Plan name is required." : undefined,
    description: !isClerk && !form.description.trim() ? "Plan description is required." : undefined,
    planKey:
      mode === "create" && !/^[a-z0-9][a-z0-9_-]{1,49}$/.test(form.planKey)
        ? "Use 2–50 lowercase letters, numbers, dashes or underscores."
        : undefined,
    seatLimit:
      seatLimitNum !== null && (!Number.isInteger(seatLimitNum) || seatLimitNum < 1)
        ? "Enter a whole number of seats (1 or more), or leave empty."
        : seatLimitNum !== null && form.targetCustomer === "Individual"
          ? "Seat limits apply to Team and Enterprise plans only."
          : undefined,
  };
  const featureErrors = entitlementErrors(form.features);
  const hasErrors = Object.values(errors).some(Boolean) || Object.keys(featureErrors).length > 0;
  const enabledCount = ENTITLEMENT_FEATURES.filter((f) => form.features[f.id]?.enabled).length;
  const err = (k: string) => (submitted ? errors[k] : undefined) || serverErrors[k] || undefined;

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (readOnly) return;
    setSubmitted(true);
    if (!hasErrors) setConfirm(true);
  }

  async function save() {
    setBusy(true);
    const entitlements = toPayload(form.features);
    const common = { planType: form.planType, targetCustomer: form.targetCustomer, seatLimit: seatLimitNum, entitlements };
    const { res, data: json } =
      mode === "create"
        ? await postJson("/api/admin/subscription-plans", {
            ...common,
            planKey: form.planKey,
            name: form.name,
            description: form.description,
            status: form.status,
          })
        : await postJson(
            `/api/admin/subscription-plans/${encodeURIComponent(planKey ?? "")}`,
            isClerk
              ? { ...common, action: "config" }
              : { ...common, action: "custom", name: form.name, description: form.description, status: form.status },
            "PATCH"
          );
    setBusy(false);
    setConfirm(false);
    if (res.status === 401) {
      router.replace("/admin/login");
      return;
    }
    if (!res.ok) {
      setServerErrors((json?.fieldErrors as Record<string, string>) ?? {});
      setToast({ tone: "error", text: json?.error || "Unable to save the plan." });
      return;
    }
    setSaved(true);
  }

  const title = viewOnly ? "Plan Details" : mode === "create" ? "Create Plan" : "Edit Plan";

  if (saved) {
    return (
      <div className="flex flex-1 items-center justify-center px-4 py-10">
        <div className="flex w-full max-w-md flex-col items-center gap-4 rounded-2xl border border-border bg-card p-8 text-center shadow-sm">
          <span className="flex size-14 items-center justify-center rounded-full bg-success/15 text-success">
            <CircleCheck className="size-7" />
          </span>
          <h2 className="text-lg font-bold text-foreground">{mode === "create" ? "Plan created" : "Plan updated"}</h2>
          <p className="text-sm text-muted-foreground">
            <span className="font-semibold text-foreground">{form.name}</span> now has {enabledCount} features enabled.
          </p>
          <button
            type="button"
            onClick={() => router.push("/admin/subscription")}
            className={cn("mt-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground shadow-sm hover:opacity-90", FOCUS)}
          >
            Done
          </button>
        </div>
      </div>
    );
  }

  if (mode === "edit" && (loading || error || !plan)) {
    return (
      <div className="mx-auto flex max-w-3xl flex-col gap-5">
        <h1 className="text-2xl font-bold tracking-tight text-foreground">{title}</h1>
        <div className="rounded-2xl border border-border bg-card p-6 shadow-sm">
          {loading ? (
            <div className="flex flex-col gap-3">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="h-10 w-full animate-pulse rounded-xl bg-muted/60" />
              ))}
            </div>
          ) : (
            <div className="flex flex-col items-center gap-3 py-6 text-center">
              <p className="text-sm text-destructive">{error ?? "This plan was not found."}</p>
              <div className="flex gap-2">
                {error && (
                  <button type="button" onClick={() => void reload()} className={cn("flex items-center gap-2 rounded-xl border border-border px-4 py-2 text-sm font-semibold hover:bg-muted", FOCUS)}>
                    <RefreshCw className="size-4" /> Try again
                  </button>
                )}
                <Link href="/admin/subscription" className={cn("rounded-xl border border-border px-4 py-2 text-sm font-semibold hover:bg-muted", FOCUS)}>
                  Back to plans
                </Link>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  const pricingNote = isClerk
    ? "Prices, billing cycle, free trial and visibility of this plan are managed in Clerk Billing (Clerk Dashboard → Billing → Plans) and shown here read-only."
    : `Custom plans are priced per customer ("Contact Us") and are not billed through Clerk — the customer's terms are agreed outside the admin panel.`;

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">{title}</h1>
          <p className="mt-1 text-sm text-muted-foreground">Configure pricing, billing and feature entitlements.</p>
        </div>
        {viewOnly && plan && !plan.missingInClerk && (
          <Link
            href={`/admin/subscription/${encodeURIComponent(plan.key)}/edit`}
            className={cn("shrink-0 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground shadow-sm hover:opacity-90", FOCUS)}
          >
            Edit Plan
          </Link>
        )}
      </div>

      <ToastBanner toast={toast} />
      {plan?.missingInClerk && (
        <div className="rounded-xl border border-warning/30 bg-warning/10 px-4 py-2.5 text-sm font-medium text-warning">
          Clerk Billing no longer returns this plan. Its saved configuration grants nothing and is shown for reference only.
        </div>
      )}

      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-6">
        <section className="rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6">
          <h2 className="mb-4 text-sm font-bold text-foreground">Plan Information</h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className={cn(label, "sm:col-span-2")}>
              <span>
                Plan Name {!providerLocked && <span className="text-destructive">*</span>}
              </span>
              <input
                value={form.name}
                disabled={providerLocked}
                maxLength={80}
                onChange={(e) => {
                  set("name", e.target.value);
                  if (mode === "create" && !keyTouched) set("planKey", slugify(e.target.value));
                }}
                className={cn(field, err("name") ? "border-destructive" : "border-border", FOCUS)}
              />
              {err("name") && <span className="text-xs font-normal text-destructive">{err("name")}</span>}
            </label>

            {mode === "create" && (
              <label className={cn(label, "sm:col-span-2")}>
                <span>
                  Plan Identifier <span className="text-destructive">*</span>
                </span>
                <input
                  value={form.planKey}
                  maxLength={50}
                  onChange={(e) => {
                    setKeyTouched(true);
                    set("planKey", e.target.value.toLowerCase());
                  }}
                  className={cn(field, "font-mono", err("planKey") ? "border-destructive" : "border-border", FOCUS)}
                />
                <span className="text-xs font-normal text-muted-foreground">Stable id used by entitlements; can't be changed later.</span>
                {err("planKey") && <span className="text-xs font-normal text-destructive">{err("planKey")}</span>}
              </label>
            )}

            <label className={cn(label, "sm:col-span-2")}>
              <span>
                Plan Description {!providerLocked && <span className="text-destructive">*</span>}
              </span>
              <textarea
                rows={2}
                maxLength={500}
                value={form.description}
                disabled={providerLocked}
                onChange={(e) => set("description", e.target.value)}
                className={cn(field, err("description") ? "border-destructive" : "border-border", FOCUS)}
              />
              {err("description") && <span className="text-xs font-normal text-destructive">{err("description")}</span>}
            </label>

            <label className={label}>
              Plan Type
              <select value={form.planType} disabled={readOnly} onChange={(e) => set("planType", e.target.value)} className={cn(field, "border-border", FOCUS)}>
                {PLAN_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </label>

            <label className={label}>
              Status
              {isClerk || plan?.missingInClerk ? (
                <input value={form.status === "Active" ? "Active (publicly visible in Clerk)" : "Hidden in Clerk"} disabled className={cn(field, "border-border")} />
              ) : (
                <select value={form.status} disabled={readOnly} onChange={(e) => set("status", e.target.value)} className={cn(field, "border-border", FOCUS)}>
                  <option value="Active">Active</option>
                  <option value="Disabled">Disabled</option>
                </select>
              )}
            </label>

            <label className={label}>
              Target Customer
              <select value={form.targetCustomer} disabled={readOnly} onChange={(e) => set("targetCustomer", e.target.value)} className={cn(field, "border-border", FOCUS)}>
                {TARGET_CUSTOMERS.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </label>

            <label className={label}>
              Seat Limit
              <input
                inputMode="numeric"
                value={form.seatLimit}
                disabled={readOnly || form.targetCustomer === "Individual"}
                placeholder={form.targetCustomer === "Individual" ? "Not applicable" : "No limit"}
                onChange={(e) => set("seatLimit", e.target.value.replace(/[^\d]/g, ""))}
                className={cn(field, err("seatLimit") ? "border-destructive" : "border-border", FOCUS)}
              />
              {err("seatLimit") && <span className="text-xs font-normal text-destructive">{err("seatLimit")}</span>}
            </label>

            {isClerk && plan && (
              <>
                <label className={label}>
                  Monthly Price
                  <input value={priceLabel(plan)} disabled className={cn(field, "border-border")} />
                </label>
                <label className={label}>
                  Annual Price
                  <input value={plan.annualPrice ? `${plan.annualPrice}/year` : "—"} disabled className={cn(field, "border-border")} />
                </label>
              </>
            )}

            <div className="rounded-xl border border-border bg-muted/30 px-3.5 py-2.5 text-sm text-muted-foreground sm:col-span-2">
              {pricingNote}
              {isClerk && plan && (plan.freeTrialDays || plan.clerkFeatures.length > 0) && (
                <span className="mt-1 block text-xs">
                  {plan.freeTrialDays ? `Free trial: ${plan.freeTrialDays} days. ` : ""}
                  {plan.clerkFeatures.length > 0 ? `Clerk features: ${plan.clerkFeatures.join(", ")}.` : ""}
                </span>
              )}
              {isClerk && (
                <a
                  href="https://dashboard.clerk.com"
                  target="_blank"
                  rel="noopener noreferrer"
                  className={cn("mt-1 inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline", FOCUS)}
                >
                  Open Clerk Dashboard <ExternalLink className="size-3" />
                </a>
              )}
            </div>

            <label className={cn(label, "sm:col-span-2")}>
              Billing Cycle
              <input value={plan ? plan.billingCycle : "Custom (Enterprise)"} disabled className={cn(field, "border-border")} />
            </label>
          </div>
        </section>

        <section className="rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-bold text-foreground">Features &amp; Usage Limits</h2>
            <span className="text-xs text-muted-foreground">
              {enabledCount} of {ENTITLEMENT_FEATURES.length} enabled
            </span>
          </div>
          {isClerk && !plan?.configured && (
            <p className="mb-3 text-xs text-muted-foreground">
              No entitlements are configured for this plan yet, so nothing is restricted today. The values below match that behaviour.
            </p>
          )}
          <div className="rounded-xl border border-border">
            {ENTITLEMENT_FEATURES.map((f) => {
              const v = form.features[f.id] ?? unrestrictedValue(f);
              return (
                <div
                  key={f.id}
                  className={cn(
                    "flex flex-col gap-2 border-b border-border px-4 py-3 last:border-0 sm:flex-row sm:items-center sm:justify-between",
                    v.enabled ? "" : "opacity-60"
                  )}
                >
                  <div className="min-w-0">
                    <label className="flex items-center gap-2.5 text-sm font-semibold text-foreground">
                      <input
                        type="checkbox"
                        checked={v.enabled}
                        disabled={readOnly}
                        onChange={(e) => setFeature(f.id, { ...v, enabled: e.target.checked })}
                        className="size-4 rounded border-border accent-[var(--primary)]"
                      />
                      {f.name}
                    </label>
                    <p className="ml-[26px] mt-0.5 text-xs text-muted-foreground">
                      {f.description}
                      {!f.enforced && " Not enforced yet."}
                    </p>
                    {submitted && featureErrors[f.id] && <p className="ml-[26px] text-xs text-destructive">{featureErrors[f.id]}</p>}
                  </div>
                  {v.enabled && (
                    <div className="flex items-center gap-2 sm:ml-auto">
                      <EntitlementValueControl feature={f} value={v} disabled={readOnly} onChange={(nv) => setFeature(f.id, nv)} />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {!readOnly ? (
          <div className="flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={() => {
                setForm(formFrom(plan));
                setSubmitted(false);
                setServerErrors({});
                setKeyTouched(false);
              }}
              className={cn("rounded-xl border border-border bg-card px-5 py-2.5 text-sm font-semibold text-foreground hover:bg-muted", FOCUS)}
            >
              Reset
            </button>
            <button type="submit" className={cn("rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground shadow-sm hover:opacity-90", FOCUS)}>
              {mode === "create" ? "Create Plan" : "Save Changes"}
            </button>
          </div>
        ) : (
          <div className="flex justify-end">
            <Link href="/admin/subscription" className={cn("rounded-xl border border-border bg-card px-5 py-2.5 text-sm font-semibold text-foreground hover:bg-muted", FOCUS)}>
              Back to plans
            </Link>
          </div>
        )}
      </form>

      {confirm && (
        <ConfirmDialog
          title={mode === "create" ? "Create this plan?" : "Save changes to this plan?"}
          description={
            <span>
              {mode === "create" ? "This will add" : "This will update"} <span className="font-medium text-foreground">{form.name}</span> with {enabledCount}{" "}
              features enabled.{" "}
              {mode === "create"
                ? "Custom plans apply to an organization once linked to an active enterprise contract."
                : "Existing subscribers on this plan will see the new entitlements immediately."}
            </span>
          }
          confirmLabel={mode === "create" ? "Create plan" : "Save changes"}
          busy={busy}
          onCancel={() => setConfirm(false)}
          onConfirm={() => void save()}
        />
      )}
    </div>
  );
}
