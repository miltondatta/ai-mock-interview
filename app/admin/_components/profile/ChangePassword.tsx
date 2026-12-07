"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, CircleCheck, Eye, EyeOff, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { PASSWORD_MAX_LENGTH, passwordRules, type SecuritySettings } from "@/convex/settingsCatalog";
import { FOCUS } from "../settings/ui";

const INPUT = `w-full rounded-xl border border-border bg-card px-3.5 py-2.5 pr-10 text-sm text-foreground ${FOCUS}`;

function PasswordField({ label, value, onChange, autoComplete }: { label: string; value: string; onChange: (v: string) => void; autoComplete: string }) {
  const [show, setShow] = useState(false);
  return (
    <label className="flex flex-col gap-1.5 text-sm font-medium text-foreground">
      {label}
      <div className="relative">
        <input type={show ? "text" : "password"} value={value} maxLength={PASSWORD_MAX_LENGTH} autoComplete={autoComplete} onChange={(e) => onChange(e.target.value)} className={INPUT} />
        <button
          type="button"
          onClick={() => setShow((s) => !s)}
          aria-label={show ? "Hide password" : "Show password"}
          className={cn("absolute right-2.5 top-1/2 flex size-6 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:bg-muted", FOCUS)}
        >
          {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
        </button>
      </div>
    </label>
  );
}

// Change Password (M10). The checklist mirrors the Security Settings policy;
// the server enforces it again and success is shown only after it confirms.
export default function ChangePassword({ policy, mustChangePassword }: { policy: SecuritySettings; mustChangePassword: boolean }) {
  const router = useRouter();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [success, setSuccess] = useState(false);

  const rules = passwordRules(policy, next);
  const unmet = rules.filter((r) => !r.met);
  const mismatch = confirm.length > 0 && next !== confirm;

  const submit = async () => {
    setError(null);
    if (!current) return setError("Enter your current password.");
    if (unmet.length > 0) return setError("New password does not meet all policy requirements.");
    if (!confirm || next !== confirm) return setError("New password and confirmation do not match.");
    if (current === next) return setError("New password must be different from your current password.");
    setSaving(true);
    try {
      const res = await fetch("/api/admin/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword: current, newPassword: next }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error || "Could not update the password.");
        return;
      }
      setSuccess(true);
      setCurrent("");
      setNext("");
      setConfirm("");
      router.refresh();
    } catch {
      setError("The server couldn't be reached. Your password was not changed.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto flex max-w-lg flex-col gap-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-foreground">Change Password</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {mustChangePassword && !success
            ? "You're still using the temporary password — choose a new one now."
            : "Choose a strong, unique password for your admin account."}
        </p>
      </div>

      {success ? (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-success/30 bg-success/5 px-6 py-10 text-center">
          <span className="flex size-12 items-center justify-center rounded-full bg-success/10 text-success">
            <CircleCheck className="size-6" />
          </span>
          <h2 className="text-base font-bold text-foreground">Password changed successfully</h2>
          <p className="max-w-xs text-sm text-muted-foreground">
            Your password was updated. You&apos;ll stay signed in on this device; other sessions will need to sign in again.
          </p>
          <Link href="/admin/profile" className={cn("mt-2 rounded-xl border border-border bg-card px-4 py-2.5 text-sm font-semibold text-foreground hover:bg-muted", FOCUS)}>
            Done
          </Link>
        </div>
      ) : (
        <section className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-5 shadow-sm">
          {error && (
            <div role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-2.5 text-sm font-medium text-destructive">
              {error}
            </div>
          )}
          <PasswordField label="Current Password" value={current} onChange={setCurrent} autoComplete="current-password" />
          <PasswordField label="New Password" value={next} onChange={setNext} autoComplete="new-password" />
          <PasswordField label="Confirm New Password" value={confirm} onChange={setConfirm} autoComplete="new-password" />
          {mismatch && <p className="-mt-2 text-xs font-medium text-destructive">Passwords do not match.</p>}
          <div className="rounded-xl border border-border bg-muted/20 p-3.5">
            <p className="mb-2 text-xs font-semibold text-foreground">Password requirements</p>
            <ul className="flex flex-col gap-1.5">
              {rules.map((r) => (
                <li key={r.id} className={cn("flex items-center gap-2 text-xs", r.met ? "text-success" : "text-muted-foreground")}>
                  {r.met ? <Check className="size-3.5" /> : <X className="size-3.5" />} {r.label}
                </li>
              ))}
            </ul>
            <p className="mt-2 text-[11px] text-muted-foreground">Set in Settings › Security Settings. Changing the password signs out your other sessions.</p>
          </div>
          <div className="mt-1 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setCurrent("");
                setNext("");
                setConfirm("");
                setError(null);
              }}
              className={cn("rounded-xl border border-border bg-card px-4 py-2.5 text-sm font-semibold text-foreground hover:bg-muted", FOCUS)}
            >
              Clear
            </button>
            <button type="button" onClick={submit} disabled={saving} className={cn("rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50", FOCUS)}>
              {saving ? "Updating…" : "Update Password"}
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
