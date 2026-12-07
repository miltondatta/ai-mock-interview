"use client";

import React, { useCallback, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { cn } from "@/lib/utils";
import ConfirmDialog from "../ConfirmDialog";
import { FOCUS, SaveFailureBanner, SaveToast, SuccessBanner, ValidationBanner } from "./ui";

// Approved SettingsSectionLayout: page title/description, feedback banners,
// the section's cards, and the sticky Cancel / Save Changes bar
// (showSaveBar=false for list-style and read-only sections).

interface SettingsSectionProps {
  title: string;
  description: string;
  children: React.ReactNode;
  showSaveBar?: boolean;
  dirty?: boolean;
  saving?: boolean;
  onSave?: () => void;
  onCancel?: () => void;
  banner?: React.ReactNode;
  headerAction?: React.ReactNode;
}

export default function SettingsSection({
  title,
  description,
  children,
  showSaveBar = true,
  dirty = false,
  saving = false,
  onSave,
  onCancel,
  banner,
  headerAction,
}: SettingsSectionProps) {
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">{title}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{description}</p>
        </div>
        {headerAction}
      </div>
      {banner}
      <div className="flex flex-col gap-5">{children}</div>
      {showSaveBar && (
        <div className="sticky bottom-0 -mx-4 flex items-center justify-end gap-3 border-t border-border bg-background/95 px-4 py-4 backdrop-blur sm:mx-0 sm:rounded-xl sm:border sm:bg-card sm:px-5 sm:shadow-sm">
          {dirty && !saving && <span className="mr-auto text-xs text-muted-foreground">You have unsaved changes.</span>}
          <button
            type="button"
            onClick={onCancel}
            disabled={!dirty || saving}
            className={cn("rounded-xl border border-border bg-card px-5 py-2.5 text-sm font-semibold text-foreground hover:bg-muted disabled:opacity-50", FOCUS)}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onSave}
            disabled={!dirty || saving}
            className={cn("rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground shadow-sm hover:opacity-90 disabled:opacity-50", FOCUS)}
          >
            {saving ? "Saving…" : "Save Changes"}
          </button>
        </div>
      )}
    </div>
  );
}

type SubmitResult = { ok: boolean; data: { error?: string; fieldErrors?: Record<string, string> } & Record<string, unknown> };

// Form state for an editable settings section: dirty tracking, client
// validation, confirm-before-save, server errors (validation vs. save failure),
// and the save confirmation shown only after the server confirms the save.
export function useSettingsForm<T extends Record<string, unknown>>({
  initial,
  validate,
  submit,
  sectionName,
  confirm,
}: {
  initial: T;
  validate: (values: T) => Record<string, string>;
  submit: (values: T) => Promise<SubmitResult>;
  sectionName: string;
  confirm: { title: string; description: string };
}) {
  const router = useRouter();
  const [baseline, setBaseline] = useState<T>(initial);
  const [values, setValues] = useState<T>(initial);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [showValidation, setShowValidation] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const dirty = useMemo(() => JSON.stringify(values) !== JSON.stringify(baseline), [values, baseline]);

  const set = useCallback(<K extends keyof T>(key: K, value: T[K]) => {
    setValues((v) => ({ ...v, [key]: value }));
    setSaved(null);
    setFieldErrors((e) => {
      if (!e[key as string]) return e;
      const next = { ...e };
      delete next[key as string];
      return next;
    });
  }, []);

  const requestSave = () => {
    setSaveError(null);
    const errors = validate(values);
    setFieldErrors(errors);
    setShowValidation(Object.keys(errors).length > 0);
    if (Object.keys(errors).length === 0) setConfirmOpen(true);
  };

  const doSave = async () => {
    setConfirmOpen(false);
    setSaving(true);
    setSaveError(null);
    try {
      const res = await submit(values);
      if (!res.ok) {
        if (res.data.fieldErrors && Object.keys(res.data.fieldErrors).length > 0) {
          setFieldErrors(res.data.fieldErrors);
          setShowValidation(true);
        } else {
          setSaveError(res.data.error || "The configuration service returned an error.");
        }
        return;
      }
      setBaseline(values);
      setFieldErrors({});
      setShowValidation(false);
      setSaved(`${sectionName} saved successfully.`);
      setToast(`${sectionName} updated successfully.`);
      router.refresh();
    } catch {
      setSaveError("The configuration service couldn't be reached.");
    } finally {
      setSaving(false);
    }
  };

  const cancel = () => {
    setValues(baseline);
    setFieldErrors({});
    setShowValidation(false);
    setSaveError(null);
  };

  const errorCount = Object.keys(fieldErrors).length;
  const banner = (
    <>
      {saved && <SuccessBanner>{saved}</SuccessBanner>}
      {saveError && <SaveFailureBanner message={saveError} onRetry={doSave} retrying={saving} />}
      {showValidation && errorCount > 0 && <ValidationBanner count={errorCount} />}
    </>
  );

  const overlays = (
    <>
      {confirmOpen && (
        <ConfirmDialog
          title={confirm.title}
          description={confirm.description}
          confirmLabel="Save changes"
          onCancel={() => setConfirmOpen(false)}
          onConfirm={doSave}
        />
      )}
      {toast && <SaveToast message={toast} onClose={() => setToast(null)} />}
    </>
  );

  return { values, set, setValues, dirty, saving, fieldErrors, requestSave, cancel, banner, overlays };
}
