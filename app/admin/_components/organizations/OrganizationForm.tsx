"use client";

import React, { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Building2, CircleCheck, CircleX, ImagePlus, LoaderCircle, MapPin, ShieldCheck, TriangleAlert, UserRound, X } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  EMPTY_ORGANIZATION,
  ORG_LOGO_MAX_BYTES,
  ORG_LOGO_TYPES,
  ORGANIZATION_STATUSES,
  ORGANIZATION_TYPES,
  validateOrganization,
  type AdminOrganization,
  type OrganizationFormValues,
} from "@/lib/adminOrganizationShared";
import ConfirmDialog from "../ConfirmDialog";
import { formatDateTime } from "../../_lib/format";

// Create/Edit Organization - approved MagicPath design "smooth-forest-9795".
// The design's "Subscription & Contract" section is replaced by Address and
// Administrative sections: organization plans/seats arrive in M5/M7.

const FOCUS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";

type Key = keyof OrganizationFormValues;

function Field({
  label,
  required,
  error,
  hint,
  className,
  children,
}: {
  label: string;
  required?: boolean;
  error?: string;
  hint?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <label className={cn("flex flex-col gap-1.5 text-sm font-medium text-foreground", className)}>
      <span>
        {label} {required && <span className="text-destructive">*</span>}
      </span>
      {children}
      {error ? (
        <span className="text-xs font-normal text-destructive">{error}</span>
      ) : hint ? (
        <span className="text-xs font-normal text-muted-foreground">{hint}</span>
      ) : null}
    </label>
  );
}

const inputCls = (invalid?: boolean) =>
  cn("w-full rounded-xl border bg-card px-3.5 py-2.5 text-sm text-foreground placeholder:text-muted-foreground", FOCUS, invalid ? "border-destructive" : "border-border");

function toValues(o?: AdminOrganization): OrganizationFormValues {
  if (!o) return EMPTY_ORGANIZATION;
  return {
    name: o.name,
    code: o.code,
    type: o.type,
    description: o.description ?? "",
    website: o.website ?? "",
    contactName: o.contactName,
    contactEmail: o.contactEmail,
    contactPhone: o.contactPhone ?? "",
    addressLine: o.addressLine ?? "",
    city: o.city ?? "",
    state: o.state ?? "",
    country: o.country ?? "",
    postalCode: o.postalCode ?? "",
    status: o.status,
  };
}

export default function OrganizationForm({ mode, initial }: { mode: "create" | "edit"; initial?: AdminOrganization }) {
  const router = useRouter();
  const start = useMemo(() => toValues(initial), [initial]);
  const [values, setValues] = useState<OrganizationFormValues>(start);
  const [touched, setTouched] = useState<Partial<Record<Key, boolean>>>({});
  const [attempted, setAttempted] = useState(false);
  const [serverErrors, setServerErrors] = useState<Partial<Record<string, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [codeTaken, setCodeTaken] = useState<{ id: string; name: string } | null>(null);
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoPreview, setLogoPreview] = useState<string | null>(initial?.logoUrl ?? null);
  const [removeLogo, setRemoveLogo] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [duplicateName, setDuplicateName] = useState<{ id: string; name: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<{ id: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  // Reuse an already-uploaded logo when a save is retried (e.g. after the duplicate-name prompt).
  const uploadedRef = useRef<{ file: File; storageId: string } | null>(null);

  const errors = validateOrganization(values);
  const errorFor = (k: string) =>
    (touched[k as Key] || attempted ? errors[k as Key] : undefined) ?? serverErrors[k];

  const set = (k: Key, v: string) => {
    setValues((p) => ({ ...p, [k]: v }));
    if (serverErrors[k]) setServerErrors((p) => ({ ...p, [k]: undefined }));
    if (k === "code") setCodeTaken(null);
  };
  const blur = (k: Key) => setTouched((t) => ({ ...t, [k]: true }));

  const checkCode = async () => {
    blur("code");
    const code = values.code.trim();
    if (!code || errors.code) return;
    try {
      const qs = new URLSearchParams({ code });
      if (initial) qs.set("excludeId", initial._id);
      const res = await fetch(`/api/admin/organizations/check-code?${qs}`, { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.existing) setCodeTaken({ id: data.existing._id, name: data.existing.name });
    } catch {
      // Non-blocking: Convex enforces uniqueness on save.
    }
  };

  const pickLogo = (f: File | undefined) => {
    setServerErrors((p) => ({ ...p, logo: undefined }));
    if (!f) return;
    if (!ORG_LOGO_TYPES.includes(f.type)) {
      setServerErrors((p) => ({ ...p, logo: "Logo must be a PNG, JPG, WEBP or GIF image." }));
      return;
    }
    if (f.size > ORG_LOGO_MAX_BYTES) {
      setServerErrors((p) => ({ ...p, logo: "Logo must be 2 MB or smaller." }));
      return;
    }
    setLogoFile(f);
    setRemoveLogo(false);
    setLogoPreview(URL.createObjectURL(f));
  };

  const requestSave = (e: React.FormEvent) => {
    e.preventDefault();
    setAttempted(true);
    setFormError(null);
    if (Object.keys(errors).length > 0 || codeTaken) return;
    setConfirming(true);
  };

  const uploadLogo = async (): Promise<string | undefined> => {
    if (!logoFile) return undefined;
    if (uploadedRef.current?.file === logoFile) return uploadedRef.current.storageId;
    const res = await fetch("/api/admin/organizations/logo-upload-url", { method: "POST" });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.uploadUrl) throw new Error(data?.error || "Unable to upload the logo.");
    const up = await fetch(data.uploadUrl, { method: "POST", headers: { "Content-Type": logoFile.type }, body: logoFile });
    const upData = await up.json().catch(() => ({}));
    if (!up.ok || !upData.storageId) throw new Error("Unable to upload the logo.");
    uploadedRef.current = { file: logoFile, storageId: upData.storageId };
    return upData.storageId as string;
  };

  const save = async (allowDuplicateName = false) => {
    setSaving(true);
    setFormError(null);
    try {
      const logoStorageId = await uploadLogo();
      const payload = {
        ...values,
        code: values.code.trim().toUpperCase(),
        logoStorageId,
        removeLogo: removeLogo && !logoStorageId,
        allowDuplicateName,
      };
      const res = await fetch(mode === "create" ? "/api/admin/organizations" : `/api/admin/organizations/${initial!._id}`, {
        method: mode === "create" ? "POST" : "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) {
        router.replace("/admin/login");
        return;
      }
      if (!res.ok) {
        if (data.code === "NAME_EXISTS") {
          setDuplicateName({ id: data.existingId, name: data.existingName });
          return;
        }
        if (data.code === "CODE_TAKEN") setCodeTaken({ id: data.existingId, name: data.existingName });
        if (data.fieldErrors) setServerErrors(data.fieldErrors);
        setFormError(data.error || "Unable to save the organization.");
        return;
      }
      setDuplicateName(null);
      setLogoFile(null);
      setSaved({ id: data.id });
      router.refresh();
    } catch (e) {
      setFormError(e instanceof Error ? e.message : "Unable to save the organization.");
    } finally {
      setSaving(false);
      setConfirming(false);
    }
  };

  if (saved) {
    return (
      <div className="flex flex-1 items-center justify-center py-10">
        <div className="flex w-full max-w-md flex-col items-center gap-4 rounded-2xl border border-border bg-card p-8 text-center shadow-sm">
          <span className="flex size-14 items-center justify-center rounded-full bg-success/15 text-success">
            <CircleCheck className="size-7" />
          </span>
          <h2 className="text-lg font-bold text-foreground">{mode === "create" ? "Organization created" : "Organization updated"}</h2>
          <p className="text-sm text-muted-foreground">
            <span className="font-semibold text-foreground">{values.name}</span> has been{" "}
            {mode === "create" ? "added to the platform" : "updated"}.
          </p>
          <div className="mt-2 flex w-full gap-3">
            <Link
              href="/admin/organizations"
              className={cn("flex-1 rounded-xl border border-border bg-card px-4 py-2.5 text-sm font-semibold text-foreground hover:bg-muted", FOCUS)}
            >
              Back to Directory
            </Link>
            <Link
              href={`/admin/organizations/${saved.id}`}
              className={cn("flex-1 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground shadow-sm hover:opacity-90", FOCUS)}
            >
              Done
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const cancelHref = mode === "edit" && initial ? `/admin/organizations/${initial._id}` : "/admin/organizations";

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-foreground">{mode === "create" ? "Create Organization" : "Edit Organization"}</h1>
        <p className="mt-1 text-sm text-muted-foreground">Register and configure a tenant organization on VivaLoops.</p>
      </div>

      {formError && (
        <div role="alert" className="flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-2.5 text-sm font-medium text-destructive">
          <CircleX className="mt-0.5 size-4 shrink-0" /> {formError}
        </div>
      )}

      <form onSubmit={requestSave} noValidate className="flex flex-col gap-6">
        <section className="rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6">
          <h2 className="mb-4 flex items-center gap-2 text-sm font-bold text-foreground">
            <Building2 className="size-4 text-primary" /> Organization Information
          </h2>
          <div className="mb-4 flex items-center gap-4">
            <span className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-border bg-muted/40 text-muted-foreground">
              {logoPreview && !removeLogo ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={logoPreview} alt="Organization logo preview" className="size-full object-cover" />
              ) : (
                <Building2 className="size-6" />
              )}
            </span>
            <div className="flex flex-col gap-1.5">
              <span className="text-sm font-medium text-foreground">Organization Logo</span>
              <div className="flex flex-wrap gap-2">
                <input
                  ref={fileRef}
                  type="file"
                  accept={ORG_LOGO_TYPES.join(",")}
                  className="sr-only"
                  aria-label="Choose organization logo"
                  onChange={(e) => pickLogo(e.target.files?.[0])}
                />
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className={cn("flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-muted", FOCUS)}
                >
                  <ImagePlus className="size-3.5" /> {logoPreview && !removeLogo ? "Replace" : "Upload"}
                </button>
                {logoPreview && !removeLogo && (
                  <button
                    type="button"
                    onClick={() => {
                      setLogoFile(null);
                      setRemoveLogo(true);
                      if (fileRef.current) fileRef.current.value = "";
                    }}
                    className={cn("flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-muted-foreground hover:bg-muted", FOCUS)}
                  >
                    <X className="size-3.5" /> Remove
                  </button>
                )}
              </div>
              {serverErrors.logo ? (
                <span className="text-xs text-destructive">{serverErrors.logo}</span>
              ) : (
                <span className="text-xs text-muted-foreground">PNG, JPG, WEBP or GIF, up to 2 MB. Optional.</span>
              )}
            </div>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Organization Name" required error={errorFor("name")}>
              <input value={values.name} onChange={(e) => set("name", e.target.value)} onBlur={() => blur("name")} className={inputCls(Boolean(errorFor("name")))} />
            </Field>
            <Field label="Organization Type" required error={errorFor("type")}>
              <select value={values.type} onChange={(e) => set("type", e.target.value)} onBlur={() => blur("type")} className={inputCls(Boolean(errorFor("type")))}>
                <option value="">Select type</option>
                {ORGANIZATION_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Organization Code" required error={errorFor("code")} hint="Unique. Uppercase letters, numbers and dashes.">
              <input
                value={values.code}
                onChange={(e) => set("code", e.target.value.toUpperCase())}
                onBlur={checkCode}
                placeholder="e.g. ACME-CORP"
                className={inputCls(Boolean(errorFor("code") || codeTaken))}
              />
            </Field>
            <Field label="Website" error={errorFor("website")}>
              <input value={values.website} onChange={(e) => set("website", e.target.value)} onBlur={() => blur("website")} placeholder="https://example.com" className={inputCls(Boolean(errorFor("website")))} />
            </Field>
            <Field label="Organization Description" className="sm:col-span-2">
              <textarea value={values.description} onChange={(e) => set("description", e.target.value)} rows={3} maxLength={1000} className={inputCls()} />
            </Field>
          </div>
          {codeTaken && (
            <div className="mt-4 flex items-start gap-2 rounded-xl border border-warning/30 bg-warning/10 px-3.5 py-2.5 text-xs text-warning-foreground">
              <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
              <span>
                An organization with the code &quot;{values.code.trim()}&quot; already exists ({codeTaken.name}). Choose a different
                code or{" "}
                <Link href={`/admin/organizations/${codeTaken.id}/edit`} className="font-semibold underline underline-offset-2">
                  edit the existing organization
                </Link>{" "}
                instead.
              </span>
            </div>
          )}
        </section>

        <section className="rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6">
          <h2 className="mb-4 flex items-center gap-2 text-sm font-bold text-foreground">
            <UserRound className="size-4 text-primary" /> Primary Contact
          </h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Contact Person" required error={errorFor("contactName")}>
              <input value={values.contactName} onChange={(e) => set("contactName", e.target.value)} onBlur={() => blur("contactName")} className={inputCls(Boolean(errorFor("contactName")))} />
            </Field>
            <Field label="Official Email" required error={errorFor("contactEmail")}>
              <input type="email" value={values.contactEmail} onChange={(e) => set("contactEmail", e.target.value)} onBlur={() => blur("contactEmail")} className={inputCls(Boolean(errorFor("contactEmail")))} />
            </Field>
            <Field label="Phone Number">
              <input type="tel" value={values.contactPhone} onChange={(e) => set("contactPhone", e.target.value)} className={inputCls()} />
            </Field>
          </div>
        </section>

        <section className="rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6">
          <h2 className="mb-4 flex items-center gap-2 text-sm font-bold text-foreground">
            <MapPin className="size-4 text-primary" /> Address
          </h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Address" className="sm:col-span-2">
              <input value={values.addressLine} onChange={(e) => set("addressLine", e.target.value)} className={inputCls()} />
            </Field>
            <Field label="City">
              <input value={values.city} onChange={(e) => set("city", e.target.value)} className={inputCls()} />
            </Field>
            <Field label="State / Division">
              <input value={values.state} onChange={(e) => set("state", e.target.value)} className={inputCls()} />
            </Field>
            <Field label="Country">
              <input value={values.country} onChange={(e) => set("country", e.target.value)} className={inputCls()} />
            </Field>
            <Field label="Postal Code">
              <input value={values.postalCode} onChange={(e) => set("postalCode", e.target.value)} className={inputCls()} />
            </Field>
          </div>
        </section>

        <section className="rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6">
          <h2 className="mb-4 flex items-center gap-2 text-sm font-bold text-foreground">
            <ShieldCheck className="size-4 text-primary" /> Administrative
          </h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Organization Status" required>
              <select value={values.status} onChange={(e) => set("status", e.target.value)} className={inputCls()}>
                {ORGANIZATION_STATUSES.filter((s) => mode === "edit" || s !== "Archived").map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </Field>
            {mode === "edit" && initial && (
              <Field label="Created Date" hint={`Created by ${initial.createdBy}`}>
                <input value={formatDateTime(initial.createdAt)} disabled className={cn(inputCls(), "bg-muted/60 text-muted-foreground")} />
              </Field>
            )}
          </div>
          <p className="mt-3 text-xs text-muted-foreground">
            Subscription plans and seat allocation for organizations are configured in later milestones.
          </p>
        </section>

        <div className="flex items-center justify-end gap-3">
          <Link href={cancelHref} className={cn("rounded-xl border border-border bg-card px-5 py-2.5 text-sm font-semibold text-foreground hover:bg-muted", FOCUS)}>
            Cancel
          </Link>
          <button
            type="submit"
            disabled={saving}
            className={cn("flex items-center gap-1.5 rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground shadow-sm hover:opacity-90 disabled:opacity-60", FOCUS)}
          >
            {saving && <LoaderCircle className="size-4 animate-spin" />}
            {mode === "create" ? "Create Organization" : "Save Changes"}
          </button>
        </div>
      </form>

      {confirming && (
        <ConfirmDialog
          title={mode === "create" ? "Create this organization?" : "Save changes to this organization?"}
          description={
            <span>
              {mode === "create" ? "This will add" : "This will update"} <span className="font-medium text-foreground">{values.name.trim()}</span> (
              {values.code.trim().toUpperCase()}, {values.type}) with status {values.status}.
            </span>
          }
          confirmLabel={mode === "create" ? "Create organization" : "Save changes"}
          busy={saving}
          onCancel={() => setConfirming(false)}
          onConfirm={() => save(false)}
        />
      )}
      {duplicateName && (
        <ConfirmDialog
          title="An organization with this name exists"
          description={
            <span>
              <span className="font-medium text-foreground">{duplicateName.name}</span> is already registered.{" "}
              <Link href={`/admin/organizations/${duplicateName.id}`} className="font-semibold text-primary underline underline-offset-2">
                View it
              </Link>{" "}
              to avoid a duplicate, or continue if this is a different organization.
            </span>
          }
          confirmLabel={mode === "create" ? "Create anyway" : "Save anyway"}
          busy={saving}
          onCancel={() => setDuplicateName(null)}
          onConfirm={() => save(true)}
        />
      )}
    </div>
  );
}
