"use client";

import React, { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Camera, KeyRound, LogOut, Monitor, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { PROFILE_IMAGE_MAX_BYTES, validateAdminProfile } from "@/convex/settingsCatalog";
import ConfirmDialog from "../ConfirmDialog";
import { adminInitials } from "../useAdminSignOut";
import { FOCUS, Field, Notice, SaveFailureBanner, SaveToast, SuccessBanner, ValidationBanner, fieldClass, postJson } from "../settings/ui";
import { formatDateTime, relativeTime } from "../../_lib/format";

type Profile = {
  username: string;
  displayName: string;
  contactEmail: string;
  imageUrl: string | null;
  hasImage: boolean;
  passwordChangedAt: number | null;
  mustChangePassword: boolean;
  sessions: { id: string; createdAt: number; expiresAt: number; current: boolean }[];
};

const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"];

// My Profile (M10). Edits only the signed-in administrator account; the
// username stays the login identity. Device/location aren't recorded for
// admin sessions, so sessions show their sign-in and expiry times.
export default function MyProfile({ profile }: { profile: Profile }) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [baseline, setBaseline] = useState({ displayName: profile.displayName, contactEmail: profile.contactEmail });
  const [form, setForm] = useState(baseline);
  // Pending image change: File = new upload, null = remove, undefined = unchanged.
  const [image, setImage] = useState<File | null | undefined>(undefined);
  const [preview, setPreview] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<Profile["sessions"][number] | null>(null);
  const [revoking, setRevoking] = useState(false);

  const dirty = form.displayName !== baseline.displayName || form.contactEmail !== baseline.contactEmail || image !== undefined;
  const shownName = form.displayName.trim() || profile.username;
  const shownImage = image === null ? null : preview ?? profile.imageUrl;

  const pickImage = (file: File | undefined) => {
    if (!file) return;
    if (!IMAGE_TYPES.includes(file.type) || file.size > PROFILE_IMAGE_MAX_BYTES) {
      setErrors((e) => ({ ...e, image: "Profile image must be a PNG, JPG, WEBP or GIF image up to 2 MB." }));
      return;
    }
    setErrors(({ image: _image, ...rest }) => rest);
    setImage(file);
    setPreview(URL.createObjectURL(file));
    setSaved(false);
  };

  const cancel = () => {
    setForm(baseline);
    setImage(undefined);
    setPreview(null);
    setErrors({});
    setSaveError(null);
  };

  const save = async () => {
    setSaveError(null);
    setSaved(false);
    const v = validateAdminProfile(form.displayName, form.contactEmail);
    setErrors(v);
    if (Object.keys(v).length > 0) return;
    setSaving(true);
    try {
      let imageStorageId: string | null | undefined = image === null ? null : undefined;
      if (image) {
        const urlRes = await postJson("/api/admin/profile/image-upload-url", "POST", {});
        if (!urlRes.ok || typeof urlRes.data.uploadUrl !== "string") throw new Error(urlRes.data.error || "Unable to prepare the image upload.");
        const up = await fetch(urlRes.data.uploadUrl, { method: "POST", headers: { "Content-Type": image.type }, body: image });
        const upData = (await up.json().catch(() => ({}))) as { storageId?: string };
        if (!up.ok || !upData.storageId) throw new Error("The image upload failed.");
        imageStorageId = upData.storageId;
      }
      const res = await postJson("/api/admin/profile", "PATCH", { ...form, ...(imageStorageId !== undefined ? { imageStorageId } : {}) });
      if (!res.ok) {
        if (res.data.fieldErrors) setErrors(res.data.fieldErrors);
        else setSaveError(res.data.error || "The profile service returned an error.");
        return;
      }
      setBaseline(form);
      setImage(undefined);
      setSaved(true);
      setToast("Profile updated.");
      router.refresh();
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : "The profile service couldn't be reached.");
    } finally {
      setSaving(false);
    }
  };

  const revoke = async (id: string) => {
    setRevoking(true);
    setSaveError(null);
    try {
      const res = await postJson("/api/admin/profile/sessions", "DELETE", { sessionId: id });
      setRevokeTarget(null);
      if (!res.ok) return setSaveError(res.data.error || "Couldn't sign out that session.");
      setToast("Session signed out.");
      router.refresh();
    } finally {
      setRevoking(false);
    }
  };

  const errorCount = Object.keys(errors).length;

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-foreground">My Profile</h1>
        <p className="mt-1 text-sm text-muted-foreground">Personal information, security and account preferences.</p>
      </div>
      {saved && <SuccessBanner>Profile updated.</SuccessBanner>}
      {saveError && <SaveFailureBanner message={saveError} onRetry={dirty ? save : undefined} retrying={saving} />}
      {errorCount > 0 && <ValidationBanner count={errorCount} />}

      <section className="rounded-2xl border border-border bg-card p-5 shadow-sm">
        <h2 className="mb-4 text-sm font-bold text-foreground">Personal Information</h2>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
          <div className="flex flex-col items-center gap-2">
            <div className="relative">
              {shownImage ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={shownImage} alt="Profile" className="size-20 rounded-full object-cover" />
              ) : (
                <div className="flex size-20 items-center justify-center rounded-full bg-primary text-xl font-bold text-primary-foreground">{adminInitials(shownName)}</div>
              )}
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                aria-label="Upload profile image"
                className={cn("absolute -bottom-1 -right-1 flex size-7 items-center justify-center rounded-full border border-border bg-card text-foreground shadow-sm hover:bg-muted", FOCUS)}
              >
                <Camera className="size-3.5" />
              </button>
              <input
                ref={fileRef}
                type="file"
                accept={IMAGE_TYPES.join(",")}
                className="hidden"
                onChange={(e) => {
                  pickImage(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
            </div>
            <span className="text-xs text-muted-foreground">Profile Image</span>
            {shownImage && (
              <button type="button" onClick={() => { setImage(profile.hasImage ? null : undefined); setPreview(null); }} className="flex items-center gap-1 text-xs font-medium text-destructive hover:underline">
                <Trash2 className="size-3" /> Remove
              </button>
            )}
            {errors.image && <span className="max-w-[10rem] text-center text-xs text-destructive">{errors.image}</span>}
          </div>
          <div className="grid flex-1 grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Display Name" error={errors.displayName} hint="Shown in the admin header and sidebar.">
              <input value={form.displayName} maxLength={80} placeholder={profile.username} onChange={(e) => { setForm({ ...form, displayName: e.target.value }); setSaved(false); }} className={fieldClass(errors.displayName)} />
            </Field>
            <Field label="Username" hint="Your sign-in identity; it can't be changed.">
              <input value={profile.username} disabled className={cn(fieldClass(), "cursor-not-allowed opacity-60")} />
            </Field>
            <Field label="Contact Email" error={errors.contactEmail} className="sm:col-span-2" hint="For your reference only — the admin panel sends no email.">
              <input type="email" value={form.contactEmail} onChange={(e) => { setForm({ ...form, contactEmail: e.target.value }); setSaved(false); }} className={fieldClass(errors.contactEmail)} />
            </Field>
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-border bg-card p-5 shadow-sm">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-bold text-foreground">Password</h2>
            <p className="text-xs text-muted-foreground">
              {profile.mustChangePassword
                ? "You're still using the temporary password."
                : profile.passwordChangedAt
                  ? `Last changed ${relativeTime(profile.passwordChangedAt)}.`
                  : "Last change date not recorded."}
            </p>
          </div>
          <Link href="/admin/profile/change-password" className={cn("flex items-center gap-2 self-start rounded-xl border border-border bg-card px-4 py-2.5 text-sm font-semibold text-foreground hover:bg-muted sm:self-auto", FOCUS)}>
            <KeyRound className="size-4" /> Change Password
          </Link>
        </div>
      </section>

      <section className="rounded-2xl border border-border bg-card p-5 shadow-sm">
        <h2 className="mb-1 text-sm font-bold text-foreground">Session Management</h2>
        <p className="mb-3 text-xs text-muted-foreground">Active administrator sessions. Device and location aren&apos;t recorded.</p>
        <div className="flex flex-col divide-y divide-border">
          {profile.sessions.map((s) => (
            <div key={s.id} className="flex items-center justify-between gap-3 py-3">
              <div className="flex items-center gap-3">
                <span className="flex size-9 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                  <Monitor className="size-4" />
                </span>
                <div>
                  <p className="text-sm font-medium text-foreground">
                    Signed in {formatDateTime(s.createdAt)}
                    {s.current && <span className="ml-1.5 rounded-full bg-success/10 px-2 py-0.5 text-xs font-medium text-success">This session</span>}
                  </p>
                  <p className="text-xs text-muted-foreground">Expires {formatDateTime(s.expiresAt)}</p>
                </div>
              </div>
              {!s.current && (
                <button type="button" onClick={() => setRevokeTarget(s)} className={cn("flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-semibold text-destructive hover:bg-destructive/10", FOCUS)}>
                  <LogOut className="size-3.5" /> Revoke
                </button>
              )}
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-2xl border border-border bg-card p-5 shadow-sm">
        <h2 className="mb-3 text-sm font-bold text-foreground">Account Preferences</h2>
        <Notice>Email digests and product announcements aren&apos;t available: no email or notification service is integrated.</Notice>
      </section>

      <div className="sticky bottom-0 -mx-4 flex items-center justify-end gap-3 border-t border-border bg-background/95 px-4 py-4 backdrop-blur sm:mx-0 sm:rounded-xl sm:border sm:bg-card sm:px-5 sm:shadow-sm">
        <button type="button" onClick={cancel} disabled={!dirty || saving} className={cn("rounded-xl border border-border bg-card px-5 py-2.5 text-sm font-semibold text-foreground hover:bg-muted disabled:opacity-50", FOCUS)}>
          Cancel
        </button>
        <button type="button" onClick={save} disabled={!dirty || saving} className={cn("rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground shadow-sm hover:opacity-90 disabled:opacity-50", FOCUS)}>
          {saving ? "Saving…" : "Save Changes"}
        </button>
      </div>

      {revokeTarget && (
        <ConfirmDialog
          title="Sign out this session?"
          description={`The session signed in ${formatDateTime(revokeTarget.createdAt)} will be signed out immediately.`}
          tone="destructive"
          confirmLabel="Revoke"
          busy={revoking}
          onCancel={() => setRevokeTarget(null)}
          onConfirm={() => revoke(revokeTarget.id)}
        />
      )}
      {toast && <SaveToast title="Changes saved" message={toast} onClose={() => setToast(null)} />}
    </div>
  );
}
