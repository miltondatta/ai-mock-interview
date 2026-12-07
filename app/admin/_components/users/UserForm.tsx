"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CircleCheck, CircleX, Dices, Eye, EyeOff, Loader2, Mail, TriangleAlert, UserCheck, UserCog } from "lucide-react";
import { cn } from "@/lib/utils";
import ConfirmDialog from "../ConfirmDialog";

// Create/Edit User - approved MagicPath design "gentle-space-8731".
// Identity changes go through Clerk (the existing auth system); the Convex
// user record and profile phone are kept in sync by the admin API routes.

const FOCUS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type UserFormInitial = {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  status: "Active" | "Suspended" | "Pending" | "No sign-in account";
  plan: string | null;
  hasSignInAccount: boolean;
};

type Values = {
  fullName: string;
  email: string;
  phone: string;
  status: "Active" | "Suspended";
  signInMethod: "email" | "password";
  password: string;
};

type FieldErrors = Partial<Record<"fullName" | "email" | "password", string>>;

function validate(v: Values, mode: "create" | "edit"): FieldErrors {
  const e: FieldErrors = {};
  if (!v.fullName.trim()) e.fullName = "Full name is required.";
  if (mode === "create") {
    if (!v.email.trim()) e.email = "Email is required.";
    else if (!EMAIL_RE.test(v.email.trim())) e.email = "Enter a valid email address.";
    if (v.signInMethod === "password" && v.password.length < 8) {
      e.password = "Temporary password must be at least 8 characters.";
    }
  }
  return e;
}

function generatePassword() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  const bytes = new Uint32Array(12);
  crypto.getRandomValues(bytes);
  const body = Array.from(bytes, (b) => chars[b % chars.length]).join("");
  return `Vl${body}!`;
}

function Field({
  label,
  htmlFor,
  error,
  hint,
  children,
}: {
  label: string;
  htmlFor: string;
  error?: string;
  hint?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={htmlFor} className="text-sm font-medium text-foreground">
        {label}
      </label>
      {children}
      {error ? (
        <p className="text-xs font-medium text-destructive">{error}</p>
      ) : hint ? (
        <p className="text-xs text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  );
}

const inputClass = (invalid?: boolean) =>
  cn(
    "w-full rounded-xl border bg-card px-3.5 py-2.5 text-sm text-foreground placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:bg-muted/60 disabled:text-muted-foreground",
    FOCUS,
    invalid ? "border-destructive" : "border-border"
  );

interface UserFormProps {
  mode: "create" | "edit";
  initial?: UserFormInitial;
}

export default function UserForm({ mode, initial }: UserFormProps) {
  const router = useRouter();
  const startValues: Values = useMemo(
    () => ({
      fullName: initial?.fullName ?? "",
      email: initial?.email ?? "",
      phone: initial?.phone ?? "",
      status: initial?.status === "Suspended" ? "Suspended" : "Active",
      signInMethod: "email",
      password: "",
    }),
    [initial]
  );

  const [values, setValues] = useState<Values>(startValues);
  const [touched, setTouched] = useState<Partial<Record<keyof FieldErrors, boolean>>>({});
  const [serverErrors, setServerErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const [duplicate, setDuplicate] = useState<{ id: string | null; name: string | null } | null>(null);
  const [checkingEmail, setCheckingEmail] = useState(false);
  const [done, setDone] = useState<{ id: string } | null>(null);

  const clientErrors = useMemo(() => validate(values, mode), [values, mode]);
  const errorFor = (k: keyof FieldErrors) => (touched[k] ? clientErrors[k] ?? serverErrors[k] : serverErrors[k]);

  const set = <K extends keyof Values>(k: K, v: Values[K]) => {
    setValues((prev) => ({ ...prev, [k]: v }));
    if (k in serverErrors) setServerErrors((prev) => ({ ...prev, [k]: undefined }));
    if (k === "email") setDuplicate(null);
  };

  const checkEmail = async () => {
    setTouched((t) => ({ ...t, email: true }));
    const email = values.email.trim();
    if (mode !== "create" || !EMAIL_RE.test(email)) return;
    setCheckingEmail(true);
    try {
      const res = await fetch(`/api/admin/users/check-email?email=${encodeURIComponent(email)}`, { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.exists) setDuplicate({ id: data.id ?? null, name: data.name ?? null });
      else setDuplicate(null);
    } catch {
      // Non-blocking: the server re-checks on submit.
    } finally {
      setCheckingEmail(false);
    }
  };

  const statusChanging = mode === "edit" && initial && values.status !== startValues.status;
  const suspending = statusChanging && values.status === "Suspended";

  const requestSubmit = () => {
    setTouched({ fullName: true, email: true, password: true });
    setFormError(null);
    if (Object.keys(clientErrors).length > 0) return;
    if (duplicate) return;
    setConfirming(true);
  };

  const submit = async () => {
    setSaving(true);
    setFormError(null);
    try {
      const res =
        mode === "create"
          ? await fetch("/api/admin/users", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                fullName: values.fullName.trim(),
                email: values.email.trim(),
                phone: values.phone.trim(),
                status: values.status,
                signInMethod: values.signInMethod,
                password: values.signInMethod === "password" ? values.password : undefined,
              }),
            })
          : await fetch(`/api/admin/users/${encodeURIComponent(initial!.id)}`, {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                fullName: values.fullName.trim(),
                phone: values.phone.trim(),
                status: initial!.hasSignInAccount && statusChanging ? values.status : undefined,
              }),
            });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) {
        router.replace("/admin/login");
        return;
      }
      if (res.status === 207 && data.id) {
        setFormError(data.error);
        setDone({ id: data.id });
        return;
      }
      if (!res.ok) {
        if (data.fieldErrors) setServerErrors(data.fieldErrors);
        if (res.status === 409) setDuplicate({ id: data.existingId ?? null, name: null });
        setFormError(data.error || "Something went wrong. Please try again.");
        return;
      }
      setDone({ id: data.id ?? initial?.id });
      router.refresh();
    } catch {
      setFormError("Network error. Please check your connection and try again.");
    } finally {
      setSaving(false);
      setConfirming(false);
    }
  };

  /* ------------------------------ Success view ----------------------------- */
  if (done) {
    return (
      <div className="flex flex-1 items-center justify-center py-10">
        <div className="flex w-full max-w-md flex-col items-center gap-4 rounded-2xl border border-border bg-card p-8 text-center shadow-sm">
          <div className="flex size-14 items-center justify-center rounded-full bg-success/15 text-success">
            <CircleCheck className="size-7" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-foreground">
              {mode === "create" ? "User created successfully" : "Changes saved"}
            </h2>
            <p className="mt-1.5 text-sm text-muted-foreground">
              {mode === "create"
                ? values.signInMethod === "password"
                  ? `${values.fullName} can now sign in with ${values.email} and the temporary password you set.`
                  : `${values.fullName} can now sign in with ${values.email} using the app's sign-in options.`
                : `${values.fullName}'s account has been updated.`}
            </p>
            {formError && <p className="mt-2 text-xs font-medium text-warning-foreground">{formError}</p>}
          </div>
          <div className="mt-2 flex w-full gap-3">
            {mode === "create" ? (
              <button
                type="button"
                onClick={() => {
                  setValues(startValues);
                  setTouched({});
                  setServerErrors({});
                  setFormError(null);
                  setDuplicate(null);
                  setDone(null);
                }}
                className={cn(
                  "flex-1 rounded-xl border border-border bg-card px-4 py-2.5 text-sm font-semibold text-foreground hover:bg-muted",
                  FOCUS
                )}
              >
                Add Another
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setDone(null)}
                className={cn(
                  "flex-1 rounded-xl border border-border bg-card px-4 py-2.5 text-sm font-semibold text-foreground hover:bg-muted",
                  FOCUS
                )}
              >
                Back to Form
              </button>
            )}
            <Link
              href={`/admin/users/${done.id}`}
              className={cn(
                "flex-1 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground shadow-sm hover:opacity-90",
                FOCUS
              )}
            >
              View User
            </Link>
          </div>
        </div>
      </div>
    );
  }

  /* --------------------------------- Form --------------------------------- */
  const cancelHref = mode === "edit" && initial ? `/admin/users/${initial.id}` : "/admin/users";

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-foreground">{mode === "create" ? "Create User" : "Edit User"}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {mode === "create"
            ? "Add a new individual or enterprise user to VivaLoops."
            : "Update this user's information and access."}
        </p>
      </div>

      {formError && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-2.5 text-sm font-medium text-destructive"
        >
          <CircleX className="mt-0.5 size-4 shrink-0" /> {formError}
        </div>
      )}

      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          requestSubmit();
        }}
        className="flex flex-col gap-6"
      >
        {/* Account Type */}
        <section className="rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6">
          <h2 className="text-sm font-semibold text-foreground">Account Type</h2>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            {(["Individual", "Enterprise"] as const).map((type) => {
              const Icon = type === "Individual" ? UserCheck : UserCog;
              const selected = type === "Individual";
              const disabled = type === "Enterprise";
              return (
                <button
                  key={type}
                  type="button"
                  disabled={disabled}
                  aria-pressed={selected}
                  title={disabled ? "Organization accounts are not available yet" : undefined}
                  className={cn(
                    "flex items-center gap-3 rounded-xl border p-4 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-60",
                    FOCUS,
                    selected ? "border-primary bg-primary/5" : "border-border"
                  )}
                >
                  <span
                    className={cn(
                      "flex size-9 shrink-0 items-center justify-center rounded-lg",
                      selected ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"
                    )}
                  >
                    <Icon className="size-4" />
                  </span>
                  <span>
                    <span className="block text-sm font-semibold text-foreground">{type}</span>
                    <span className="block text-xs text-muted-foreground">
                      {type === "Individual"
                        ? "A candidate practicing on their own"
                        : "Organization accounts are not available yet"}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Personal Information */}
        <section className="rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6">
          <h2 className="text-sm font-semibold text-foreground">Personal Information</h2>
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Full Name" htmlFor="fullName" error={errorFor("fullName")}>
              <input
                id="fullName"
                value={values.fullName}
                onChange={(e) => set("fullName", e.target.value)}
                onBlur={() => setTouched((t) => ({ ...t, fullName: true }))}
                placeholder="Jordan Avery"
                autoComplete="off"
                aria-invalid={Boolean(errorFor("fullName"))}
                className={inputClass(Boolean(errorFor("fullName")))}
              />
            </Field>
            <Field label="Phone" htmlFor="phone" hint="Optional">
              <input
                id="phone"
                type="tel"
                value={values.phone}
                onChange={(e) => set("phone", e.target.value)}
                placeholder="+1 (555) 123-4567"
                autoComplete="off"
                className={inputClass()}
              />
            </Field>
            <div className="sm:col-span-2">
              <Field
                label="Email"
                htmlFor="email"
                error={mode === "create" ? errorFor("email") : undefined}
                hint={
                  mode === "edit"
                    ? "The email is the user's sign-in identity and links their data, so it can't be changed here."
                    : checkingEmail
                      ? "Checking for existing accounts…"
                      : undefined
                }
              >
                <input
                  id="email"
                  type="email"
                  value={values.email}
                  disabled={mode === "edit"}
                  onChange={(e) => set("email", e.target.value)}
                  onBlur={checkEmail}
                  placeholder="jordan.avery@example.com"
                  autoComplete="off"
                  aria-invalid={Boolean(mode === "create" && errorFor("email"))}
                  className={inputClass(Boolean(mode === "create" && errorFor("email")))}
                />
              </Field>
              {duplicate && (
                <div className="mt-2 flex items-start gap-2 rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-xs font-medium text-warning-foreground">
                  <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
                  <span>
                    A user with this email already exists{duplicate.name ? ` (${duplicate.name})` : ""}. Edit the existing
                    account instead
                    {duplicate.id && (
                      <>
                        {" "}
                        -{" "}
                        <Link href={`/admin/users/${duplicate.id}`} className="font-semibold underline underline-offset-2">
                          view user
                        </Link>
                      </>
                    )}
                    .
                  </span>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Access & Subscription */}
        <section className="rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6">
          <h2 className="text-sm font-semibold text-foreground">Access &amp; Subscription</h2>
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Field label="Role" htmlFor="role" hint="Candidate is the only user role today. Roles arrive with RBAC (M6).">
              <select id="role" value="Candidate" disabled className={inputClass()}>
                <option value="Candidate">Candidate</option>
              </select>
            </Field>
            <Field label="Subscription Plan" htmlFor="plan" hint="Managed in Clerk Billing by the user.">
              <select id="plan" value="current" disabled className={inputClass()}>
                <option value="current">
                  {mode === "create" ? "Default plan" : initial?.plan ?? "No subscription data"}
                </option>
              </select>
            </Field>
            <Field
              label="Account Status"
              htmlFor="status"
              hint={
                mode === "edit" && initial && !initial.hasSignInAccount
                  ? "This user has no sign-in account."
                  : mode === "create"
                    ? "Shows as Pending until the first sign-in."
                    : initial?.status === "Pending"
                      ? "Currently Pending (never signed in)."
                      : undefined
              }
            >
              <select
                id="status"
                value={values.status}
                disabled={mode === "edit" && initial ? !initial.hasSignInAccount : false}
                onChange={(e) => set("status", e.target.value as Values["status"])}
                className={inputClass()}
              >
                <option value="Active">Active</option>
                <option value="Suspended">Suspended</option>
              </select>
            </Field>
          </div>
        </section>

        {/* Sign-in method (create only) */}
        {mode === "create" && (
          <section className="rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6">
            <h2 className="text-sm font-semibold text-foreground">Sign-in Method</h2>
            <div className="mt-4 flex flex-col gap-3">
              <label
                className={cn(
                  "flex cursor-pointer items-start gap-3 rounded-xl border p-4",
                  values.signInMethod === "email" ? "border-primary bg-primary/5" : "border-border"
                )}
              >
                <input
                  type="radio"
                  name="signInMethod"
                  checked={values.signInMethod === "email"}
                  onChange={() => set("signInMethod", "email")}
                  className="mt-0.5 accent-[var(--primary)]"
                />
                <span>
                  <span className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                    <Mail className="size-3.5" /> Sign in with their email
                  </span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    No password is set. The user signs in with this email using the app&apos;s existing sign-in options.
                  </span>
                </span>
              </label>
              <label
                className={cn(
                  "flex cursor-pointer items-start gap-3 rounded-xl border p-4",
                  values.signInMethod === "password" ? "border-primary bg-primary/5" : "border-border"
                )}
              >
                <input
                  type="radio"
                  name="signInMethod"
                  checked={values.signInMethod === "password"}
                  onChange={() => set("signInMethod", "password")}
                  className="mt-0.5 accent-[var(--primary)]"
                />
                <span className="w-full">
                  <span className="text-sm font-semibold text-foreground">Set a temporary password</span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    Stored by Clerk only. Share it securely; the user can change it from their account settings.
                  </span>
                  {values.signInMethod === "password" && (
                    <span className="mt-3 flex items-center gap-2">
                      <span className="relative flex-1">
                        <input
                          type={showPassword ? "text" : "password"}
                          value={values.password}
                          onChange={(e) => set("password", e.target.value)}
                          onBlur={() => setTouched((t) => ({ ...t, password: true }))}
                          placeholder="Temporary password"
                          autoComplete="new-password"
                          aria-label="Temporary password"
                          aria-invalid={Boolean(errorFor("password"))}
                          className={cn(inputClass(Boolean(errorFor("password"))), "pr-10")}
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((v) => !v)}
                          aria-label={showPassword ? "Hide password" : "Show password"}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                        >
                          {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                        </button>
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          set("password", generatePassword());
                          setShowPassword(true);
                        }}
                        className={cn(
                          "flex items-center gap-1.5 rounded-xl border border-border bg-card px-3 py-2.5 text-xs font-semibold text-foreground hover:bg-muted",
                          FOCUS
                        )}
                      >
                        <Dices className="size-3.5" /> Generate
                      </button>
                    </span>
                  )}
                  {values.signInMethod === "password" && errorFor("password") && (
                    <span className="mt-1.5 block text-xs font-medium text-destructive">{errorFor("password")}</span>
                  )}
                </span>
              </label>
            </div>
          </section>
        )}

        <div className="flex items-center justify-end gap-3">
          <Link
            href={cancelHref}
            className={cn(
              "rounded-xl border border-border bg-card px-5 py-2.5 text-sm font-semibold text-foreground hover:bg-muted",
              FOCUS
            )}
          >
            Cancel
          </Link>
          <button
            type="submit"
            disabled={saving || Boolean(duplicate)}
            className={cn(
              "flex items-center gap-1.5 rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground shadow-sm transition-opacity hover:opacity-90 disabled:opacity-60",
              FOCUS
            )}
          >
            {saving && <Loader2 className="size-4 animate-spin" />}
            {mode === "create" ? "Create User" : "Save Changes"}
          </button>
        </div>
      </form>

      {confirming && (
        <ConfirmDialog
          title={mode === "create" ? "Create this user?" : suspending ? "Save and suspend this user?" : "Save these changes?"}
          tone={suspending ? "destructive" : "default"}
          description={
            <span>
              <span className="font-medium text-foreground">{values.fullName.trim()}</span> · {values.email.trim()} ·
              Candidate · {values.status}
              {mode === "create" && values.status === "Suspended" && (
                <span className="mt-1 block">The account will be created suspended and can&apos;t sign in until activated.</span>
              )}
              {suspending && (
                <span className="mt-1 block text-destructive">
                  They will immediately lose access to their account until reactivated.
                </span>
              )}
            </span>
          }
          confirmLabel={mode === "create" ? "Create User" : "Save Changes"}
          busy={saving}
          onCancel={() => setConfirming(false)}
          onConfirm={submit}
        />
      )}
    </div>
  );
}
