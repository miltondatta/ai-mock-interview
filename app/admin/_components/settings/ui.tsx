"use client";

import React from "react";
import { useRouter } from "next/navigation";
import { CircleAlert, CircleCheck, CloudOff, RefreshCw, Lock } from "lucide-react";
import { cn } from "@/lib/utils";

// Shared Settings UI primitives (M10), styled after the approved designs.

export const FOCUS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card";
export const FIELD = `w-full rounded-xl border border-border bg-card px-3.5 py-2.5 text-sm text-foreground disabled:cursor-not-allowed disabled:opacity-60 ${FOCUS}`;
export const fieldClass = (error?: string) => cn(FIELD, error && "border-destructive bg-destructive/5");

export function Card({ title, description, action, children, className }: { title?: React.ReactNode; description?: React.ReactNode; action?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn("rounded-2xl border border-border bg-card p-5 shadow-sm", className)}>
      {(title || action) && (
        <div className={cn("flex items-center justify-between gap-3", description ? "mb-1" : "mb-4")}>
          {title && <h2 className="text-sm font-bold text-foreground">{title}</h2>}
          {action}
        </div>
      )}
      {description && <p className="mb-4 text-xs text-muted-foreground">{description}</p>}
      {children}
    </section>
  );
}

export function Switch({ checked, onChange, tone = "primary", disabled, label }: { checked: boolean; onChange: () => void; tone?: "primary" | "destructive"; disabled?: boolean; label?: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={onChange}
      className={cn(
        "relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-50",
        checked ? (tone === "destructive" ? "bg-destructive" : "bg-primary") : "bg-muted",
        FOCUS
      )}
    >
      <span className={cn("absolute top-0.5 size-5 rounded-full bg-white shadow transition-transform", checked ? "translate-x-5" : "translate-x-0.5")} />
    </button>
  );
}

export function Field({ label, error, hint, children, className, required }: { label: React.ReactNode; error?: string; hint?: React.ReactNode; children: React.ReactNode; className?: string; required?: boolean }) {
  return (
    <label className={cn("flex flex-col gap-1.5 text-sm font-medium text-foreground", className)}>
      <span>
        {label} {required && <span className="text-destructive">*</span>}
      </span>
      {children}
      {error ? <span className="text-xs font-normal text-destructive">{error}</span> : hint ? <span className="text-xs font-normal text-muted-foreground">{hint}</span> : null}
    </label>
  );
}

export function ToggleRow({ title, description, checked, onChange, tone, disabled, note }: { title: string; description?: React.ReactNode; checked: boolean; onChange: () => void; tone?: "primary" | "destructive"; disabled?: boolean; note?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 py-3">
      <div className="min-w-0">
        <p className="text-sm font-medium text-foreground">{title}</p>
        {description && <p className="text-xs text-muted-foreground">{description}</p>}
        {note && <div className="mt-1">{note}</div>}
      </div>
      <Switch checked={checked} onChange={onChange} tone={tone} disabled={disabled} label={title} />
    </div>
  );
}

// Where a value comes from, shown next to read-only settings.
export function SourceBadge({ children, tone = "muted" }: { children: React.ReactNode; tone?: "muted" | "warning" | "success" | "primary" }) {
  const tones = {
    muted: "bg-muted text-muted-foreground",
    warning: "bg-warning/10 text-warning-foreground",
    success: "bg-success/10 text-success",
    primary: "bg-primary/10 text-primary",
  };
  return <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium", tones[tone])}>{children}</span>;
}

// A read-only setting: label, current value and where it is managed.
export function ReadOnlyRow({ label, value, source, description }: { label: string; value: React.ReactNode; source?: React.ReactNode; description?: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1 py-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
      <div className="min-w-0">
        <p className="flex items-center gap-1.5 text-sm font-medium text-foreground">
          <Lock className="size-3 text-muted-foreground" aria-hidden="true" /> {label}
        </p>
        {description && <p className="text-xs text-muted-foreground">{description}</p>}
      </div>
      <div className="flex shrink-0 flex-col items-start gap-1 sm:items-end sm:text-right">
        <span className="text-sm text-foreground/90">{value}</span>
        {source && <SourceBadge>{source}</SourceBadge>}
      </div>
    </div>
  );
}

export function Notice({ children, tone = "muted" }: { children: React.ReactNode; tone?: "muted" | "warning" }) {
  return (
    <div
      className={cn(
        "rounded-xl border px-4 py-3 text-xs",
        tone === "warning" ? "border-warning/30 bg-warning/10 text-warning-foreground" : "border-border bg-muted/20 text-muted-foreground"
      )}
    >
      {children}
    </div>
  );
}

/* ------------------- Configuration Error State (approved) ------------------- */

// Load failure: shown when a settings section can't be loaded.
export function ConfigLoadError({ message }: { message?: string }) {
  const router = useRouter();
  const [retrying, setRetrying] = React.useState(false);
  return (
    <section className="flex flex-col items-center gap-3 rounded-2xl border border-border bg-card px-6 py-14 text-center shadow-sm">
      <span className="flex size-14 items-center justify-center rounded-full bg-destructive/10 text-destructive">
        <CloudOff className="size-7" />
      </span>
      <h2 className="text-base font-bold text-foreground">Couldn&apos;t load this configuration</h2>
      <p className="max-w-sm text-sm text-muted-foreground">
        {message ||
          "We weren't able to reach the configuration service. Check your connection and try again. Your other settings sections are unaffected."}
      </p>
      <button
        type="button"
        disabled={retrying}
        onClick={() => {
          setRetrying(true);
          router.refresh();
          setTimeout(() => setRetrying(false), 1200);
        }}
        className={cn("mt-2 flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-60", FOCUS)}
      >
        <RefreshCw className={cn("size-4", retrying && "animate-spin")} /> {retrying ? "Retrying…" : "Retry"}
      </button>
    </section>
  );
}

// Save failure: edits are preserved, the admin can retry.
export function SaveFailureBanner({ message, onRetry, retrying }: { message: string; onRetry?: () => void; retrying?: boolean }) {
  return (
    <div role="alert" className="flex items-start gap-3 rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3">
      <CircleAlert className="mt-0.5 size-5 shrink-0 text-destructive" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-destructive">Couldn&apos;t save your changes</p>
        <p className="text-xs text-destructive/80">{message} Your edits are preserved — nothing was lost.</p>
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          disabled={retrying}
          className={cn("flex shrink-0 items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-60", FOCUS)}
        >
          <RefreshCw className={cn("size-3.5", retrying && "animate-spin")} /> {retrying ? "Retrying…" : "Retry Save"}
        </button>
      )}
    </div>
  );
}

// Validation error summary.
export function ValidationBanner({ count }: { count: number }) {
  return (
    <div role="alert" className="flex items-start gap-3 rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3">
      <CircleAlert className="mt-0.5 size-5 shrink-0 text-destructive" />
      <div>
        <p className="text-sm font-semibold text-destructive">
          {count} field{count === 1 ? " needs" : "s need"} attention
        </p>
        <p className="text-xs text-destructive/80">Fix the highlighted fields below, then save again.</p>
      </div>
    </div>
  );
}

/* ------------------------ Save Confirmation (approved) ----------------------- */

export function SaveToast({ title = "Changes saved", message, onClose }: { title?: string; message: string; onClose: () => void }) {
  React.useEffect(() => {
    const t = setTimeout(onClose, 3500);
    return () => clearTimeout(t);
  }, [onClose]);
  return (
    <div role="status" className="fixed bottom-6 right-6 z-[60] flex items-center gap-2.5 rounded-xl border border-success/30 bg-card px-4 py-3 shadow-lg">
      <CircleCheck className="size-5 text-success" />
      <div>
        <p className="text-sm font-semibold text-foreground">{title}</p>
        <p className="text-xs text-muted-foreground">{message}</p>
      </div>
    </div>
  );
}

export function SuccessBanner({ children }: { children: React.ReactNode }) {
  return (
    <div role="status" className="flex items-center gap-2 rounded-xl border border-success/30 bg-success/10 px-4 py-2.5 text-sm font-medium text-success">
      <CircleCheck className="size-4" /> {children}
    </div>
  );
}

export async function postJson(url: string, method: string, body: unknown) {
  const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data: data as { error?: string; fieldErrors?: Record<string, string> } & Record<string, unknown> };
}
