"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { Pencil, Plus, Trash2, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { toInterviewModeValue, validateInterviewMode } from "@/convex/settingsCatalog";
import ConfirmDialog from "../ConfirmDialog";
import SettingsSection from "./SettingsSection";
import { FOCUS, Field, Notice, SaveFailureBanner, SaveToast, SourceBadge, Switch, fieldClass, postJson } from "./ui";
import { getSettingsSection } from "./sections";

type Mode = { id: string; value: string; label: string; description: string; active: boolean; builtIn: boolean };
type Draft = { id?: string; value?: string; label: string; description: string; active: boolean };

// Interview Modes (M10, approved design smooth-tide-7866). Difficulty,
// question count and duration columns from the design are not shown: they are
// global Create Interview options in this application, not per-mode settings.
export default function InterviewModes({ modes }: { modes: Mode[] }) {
  const router = useRouter();
  const section = getSettingsSection("interview-modes");
  const [editing, setEditing] = useState<Draft | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Mode | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const toggle = async (m: Mode) => {
    setError(null);
    setBusy(m.id);
    try {
      const res = await postJson("/api/admin/interview-modes", "PATCH", { id: m.id, label: m.label, description: m.description, active: !m.active });
      if (!res.ok) return setError(res.data.error || "The configuration service returned an error.");
      setToast(`${m.label} ${m.active ? "deactivated" : "activated"}.`);
      router.refresh();
    } catch {
      setError("The configuration service couldn't be reached.");
    } finally {
      setBusy(null);
    }
  };

  const remove = async (m: Mode) => {
    setError(null);
    setBusy(m.id);
    try {
      const res = await postJson("/api/admin/interview-modes", "DELETE", { id: m.id });
      setDeleteTarget(null);
      if (!res.ok) return setError(res.data.error || "The configuration service returned an error.");
      setToast(`${m.label} deleted.`);
      router.refresh();
    } catch {
      setError("The configuration service couldn't be reached.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <SettingsSection
      title={section.name}
      description={section.description}
      showSaveBar={false}
      banner={error && <SaveFailureBanner message={error} />}
      headerAction={
        <button
          type="button"
          onClick={() => setEditing({ label: "", description: "", active: true })}
          className={cn("flex items-center gap-2 self-start rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground shadow-sm hover:opacity-90 sm:self-auto", FOCUS)}
        >
          <Plus className="size-4" /> Create Mode
        </button>
      }
    >
      <div className="rounded-2xl border border-border bg-card shadow-sm">
        {modes.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-muted-foreground">No interview modes yet. Create one to offer it on Create Interview.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-left text-sm">
              <thead>
                <tr className="border-b border-border text-xs font-medium text-muted-foreground">
                  <th className="px-4 py-3">Mode Name</th>
                  <th className="px-3 py-3">Identifier</th>
                  <th className="px-3 py-3">Type</th>
                  <th className="px-3 py-3">Active</th>
                  <th className="px-3 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {modes.map((m) => (
                  <tr key={m.id}>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-foreground">{m.label}</p>
                      {m.description && <p className="max-w-xs text-xs text-muted-foreground">{m.description}</p>}
                    </td>
                    <td className="px-3 py-3 font-mono text-xs text-foreground/80">{m.value}</td>
                    <td className="px-3 py-3">
                      <SourceBadge tone={m.builtIn ? "primary" : "muted"}>{m.builtIn ? "Built-in" : "Custom"}</SourceBadge>
                    </td>
                    <td className="px-3 py-3">
                      <Switch checked={m.active} onChange={() => toggle(m)} disabled={busy === m.id} label={`${m.label} active`} />
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setEditing({ id: m.id, value: m.value, label: m.label, description: m.description, active: m.active })}
                          title="Edit"
                          aria-label={`Edit ${m.label}`}
                          className={cn("flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground", FOCUS)}
                        >
                          <Pencil className="size-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(m)}
                          disabled={m.builtIn || busy === m.id}
                          title={m.builtIn ? "Built-in modes can't be deleted — deactivate instead" : "Delete"}
                          aria-label={`Delete ${m.label}`}
                          className={cn("flex size-8 items-center justify-center rounded-lg text-destructive hover:bg-destructive/10 disabled:opacity-30", FOCUS)}
                        >
                          <Trash2 className="size-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Notice>
        Inactive modes are hidden from the Create Interview and Interview Preferences pickers. Existing interviews keep their mode and label.
        A mode&apos;s identifier never changes after creation. Custom modes can be deleted only while no interview or saved preference uses them.
      </Notice>

      {editing && (
        <ModeFormModal
          initial={editing}
          onClose={() => setEditing(null)}
          onSaved={(label, created) => {
            setEditing(null);
            setToast(`${label} ${created ? "created" : "updated"}.`);
            router.refresh();
          }}
        />
      )}
      {deleteTarget && (
        <ConfirmDialog
          title="Delete this interview mode?"
          description={
            <span>
              Deleting <span className="font-medium text-foreground">{deleteTarget.label}</span> removes it from new interview setup. It can only be
              deleted if no interview or saved preference uses it.
            </span>
          }
          tone="destructive"
          confirmLabel="Delete mode"
          busy={busy === deleteTarget.id}
          onCancel={() => setDeleteTarget(null)}
          onConfirm={() => remove(deleteTarget)}
        />
      )}
      {toast && <SaveToast message={toast} onClose={() => setToast(null)} />}
    </SettingsSection>
  );
}

function ModeFormModal({ initial, onClose, onSaved }: { initial: Draft; onClose: () => void; onSaved: (label: string, created: boolean) => void }) {
  const [form, setForm] = useState<Draft>(initial);
  const [attempted, setAttempted] = useState(false);
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const clientErrors = validateInterviewMode(form.label, form.description);
  const errors = attempted ? { ...clientErrors, ...serverErrors } : serverErrors;
  const isEdit = !!form.id;

  const save = async () => {
    setAttempted(true);
    setError(null);
    if (Object.keys(clientErrors).length > 0) return;
    setSaving(true);
    try {
      const res = await postJson("/api/admin/interview-modes", isEdit ? "PATCH" : "POST", {
        id: form.id,
        label: form.label,
        description: form.description,
        active: form.active,
      });
      if (!res.ok) {
        if (res.data.fieldErrors) setServerErrors(res.data.fieldErrors);
        else setError(res.data.error || "The configuration service returned an error.");
        return;
      }
      onSaved(form.label.trim(), !isEdit);
    } catch {
      setError("The configuration service couldn't be reached.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/40 px-4" role="dialog" aria-modal="true">
      <button type="button" aria-label="Close" className="absolute inset-0" onClick={saving ? undefined : onClose} />
      <div className="relative w-full max-w-lg rounded-2xl border border-border bg-card p-6 shadow-xl">
        <div className="mb-4 flex items-start justify-between">
          <h2 className="text-base font-bold text-foreground">{isEdit ? "Edit Interview Mode" : "Create Interview Mode"}</h2>
          <button type="button" onClick={onClose} disabled={saving} className={cn("flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted", FOCUS)}>
            <X className="size-4" />
          </button>
        </div>
        <div className="flex flex-col gap-4">
          {error && <SaveFailureBanner message={error} />}
          <Field
            label="Mode Name"
            required
            error={errors.label}
            hint={
              isEdit ? (
                <>Identifier: <span className="font-mono">{form.value}</span> (unchanged)</>
              ) : form.label.trim() ? (
                <>Identifier: <span className="font-mono">{toInterviewModeValue(form.label) || "—"}</span></>
              ) : undefined
            }
          >
            <input
              value={form.label}
              maxLength={80}
              onChange={(e) => {
                setForm({ ...form, label: e.target.value });
                setServerErrors({});
              }}
              className={fieldClass(errors.label)}
            />
          </Field>
          <Field label="Description" error={errors.description}>
            <textarea rows={2} maxLength={300} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className={fieldClass(errors.description)} />
          </Field>
          <label className="flex items-center gap-2.5 text-sm font-medium text-foreground">
            <input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} className="size-4 rounded border-border accent-[var(--primary)]" />
            Active
          </label>
        </div>
        <div className="mt-6 flex justify-end gap-2">
          <button type="button" onClick={onClose} disabled={saving} className={cn("rounded-xl border border-border bg-card px-4 py-2.5 text-sm font-semibold text-foreground hover:bg-muted", FOCUS)}>
            Cancel
          </button>
          <button type="button" onClick={save} disabled={saving} className={cn("rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-60", FOCUS)}>
            {saving ? "Saving…" : isEdit ? "Save Changes" : "Create Mode"}
          </button>
        </div>
      </div>
    </div>
  );
}
