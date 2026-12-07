"use client";

import { Check, X } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  ENTITLEMENT_FEATURES,
  describeEntitlement,
  type EntitlementFeature,
  type EntitlementValue,
} from "@/convex/entitlementCatalog";
import { FOCUS } from "./planClient";

// Entitlement editing controls shared by Create/Edit Plan (feature rows) and
// the Feature Entitlement Matrix (cells) - M7.

// Value equivalent to "no restriction" (today's behaviour) for a feature.
export function unrestrictedValue(f: EntitlementFeature): EntitlementValue {
  if (f.kind === "limit") return { feature: f.id, enabled: true, limit: null };
  if (f.kind === "options") return { feature: f.id, enabled: true, values: (f.values ?? []).map((v) => v.value) };
  if (f.kind === "choice") return { feature: f.id, enabled: true, values: [(f.values ?? [])[(f.values ?? []).length - 1]?.value ?? ""] };
  return { feature: f.id, enabled: true };
}

// One value per catalogue feature; features without a stored value start as
// unrestricted so saving an unchanged form never removes access.
export function fullEntitlements(stored: EntitlementValue[]): Record<string, EntitlementValue> {
  const byId = new Map(stored.map((e) => [e.feature, e]));
  return Object.fromEntries(
    ENTITLEMENT_FEATURES.map((f) => {
      const s = byId.get(f.id);
      if (!s) return [f.id, unrestrictedValue(f)];
      if (!s.enabled) return [f.id, { ...unrestrictedValue(f), enabled: false }];
      return [f.id, { ...unrestrictedValue(f), ...s }];
    })
  );
}

export function toPayload(draft: Record<string, EntitlementValue>): EntitlementValue[] {
  return ENTITLEMENT_FEATURES.map((f) => {
    const e = draft[f.id] ?? unrestrictedValue(f);
    if (!e.enabled) return { feature: f.id, enabled: false };
    if (f.kind === "limit") return { feature: f.id, enabled: true, limit: e.limit ?? null };
    if (f.kind === "options" || f.kind === "choice") return { feature: f.id, enabled: true, values: e.values ?? [] };
    return { feature: f.id, enabled: true };
  });
}

const input = "rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs font-medium text-foreground disabled:opacity-50";

// Kind-specific value control (shown when the feature is enabled).
export function EntitlementValueControl({
  feature: f,
  value: e,
  onChange,
  disabled,
  compact,
}: {
  feature: EntitlementFeature;
  value: EntitlementValue;
  onChange: (v: EntitlementValue) => void;
  disabled?: boolean;
  compact?: boolean;
}) {
  if (f.kind === "boolean") return <span className="text-xs font-medium text-success">Enabled</span>;
  if (f.kind === "limit") {
    const unlimited = e.limit === null || e.limit === undefined;
    return (
      <div className={cn("flex items-center gap-2", compact && "flex-wrap")}>
        <input
          type="number"
          min={0}
          step={1}
          disabled={disabled || unlimited}
          value={unlimited ? "" : String(e.limit)}
          placeholder={unlimited ? "∞" : "0"}
          aria-label={`${f.name} limit`}
          onChange={(ev) => {
            const n = ev.target.value === "" ? 0 : Math.max(0, Math.floor(Number(ev.target.value)));
            onChange({ ...e, limit: Number.isFinite(n) ? n : 0 });
          }}
          className={cn(input, "w-20", FOCUS)}
        />
        {!compact && f.unit && <span className="text-xs text-muted-foreground">{f.unit}</span>}
        <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <input
            type="checkbox"
            disabled={disabled}
            checked={unlimited}
            onChange={(ev) => onChange({ ...e, limit: ev.target.checked ? null : 0 })}
            className="size-3.5 rounded border-border accent-[var(--primary)]"
          />
          Unlimited
        </label>
      </div>
    );
  }
  if (f.kind === "choice") {
    return (
      <select
        disabled={disabled}
        value={e.values?.[0] ?? ""}
        aria-label={f.name}
        onChange={(ev) => onChange({ ...e, values: [ev.target.value] })}
        className={cn(input, FOCUS)}
      >
        {(f.values ?? []).map((v) => (
          <option key={v.value} value={v.value}>
            {v.label}
          </option>
        ))}
      </select>
    );
  }
  // options: any combination of the allowed values
  const selected = new Set(e.values ?? []);
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      {(f.values ?? []).map((v) => (
        <label key={v.value} className="flex items-center gap-1.5 text-xs text-foreground">
          <input
            type="checkbox"
            disabled={disabled}
            checked={selected.has(v.value)}
            onChange={(ev) => {
              const next = new Set(selected);
              if (ev.target.checked) next.add(v.value);
              else next.delete(v.value);
              onChange({ ...e, values: (f.values ?? []).map((x) => x.value).filter((x) => next.has(x)) });
            }}
            className="size-3.5 rounded border-border accent-[var(--primary)]"
          />
          {v.label}
        </label>
      ))}
    </div>
  );
}

// Read-only cell (matrix view mode, design `daringly-dusk-5867`).
export function EntitlementCell({ feature: f, value: e }: { feature: EntitlementFeature; value: EntitlementValue | undefined }) {
  if (!e) return <span className="text-xs text-muted-foreground">Not configured</span>;
  if (!e.enabled) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        <X className="size-3.5" /> Unavailable
      </span>
    );
  }
  if (f.kind === "boolean") {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-success">
        <Check className="size-3.5" /> Enabled
      </span>
    );
  }
  return <span className="text-xs font-medium text-foreground">{describeEntitlement(f, e)}</span>;
}

// Client-side validation mirroring normalizeEntitlements (server re-checks).
export function entitlementErrors(draft: Record<string, EntitlementValue>) {
  const errors: Record<string, string> = {};
  for (const f of ENTITLEMENT_FEATURES) {
    const e = draft[f.id];
    if (!e?.enabled) continue;
    if ((f.kind === "options" || f.kind === "choice") && !(e.values?.length)) errors[f.id] = "Select at least one option.";
  }
  return errors;
}
