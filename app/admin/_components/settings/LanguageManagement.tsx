"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { DEFAULT_LANGUAGE_CODE } from "@/convex/settingsCatalog";
import ConfirmDialog from "../ConfirmDialog";
import GreetingEditor from "../../(protected)/settings/GreetingEditor";
import { ELEVENLABS_LANGUAGES } from "../../_lib/elevenlabsLanguages";
import SettingsSection from "./SettingsSection";
import { Card, FOCUS, Notice, SaveFailureBanner, SaveToast, SourceBadge, Switch, fieldClass, postJson } from "./ui";
import { getSettingsSection } from "./sections";

type Language = {
  id: string;
  code: string;
  label: string;
  flag: string;
  greeting: string;
  roleFallback: string;
  active: boolean;
  builtInGreeting: boolean;
  voiceTier: "multilingual" | "v3-only" | "not-listed";
};

const VOICE: Record<Language["voiceTier"], { label: string; tone: "success" | "warning" | "muted"; title: string }> = {
  multilingual: { label: "Listed (Multilingual v2 / Flash v2.5)", tone: "success", title: "ElevenLabs lists this language for its multilingual voice models." },
  "v3-only": { label: "Eleven v3 only — verify agent", tone: "warning", title: "ElevenLabs lists this language only for Eleven v3. It works by voice only if the interview agent uses a model that supports it." },
  "not-listed": { label: "Not listed by ElevenLabs", tone: "muted", title: "Not in the ElevenLabs supported-language list." },
};

// Language Management (M10, approved design kind-peak-3101). Activation is
// non-destructive: inactive languages disappear from candidate pickers while
// existing records and greetings are kept. Application UI language support,
// interview language and voice support are shown separately.
export default function LanguageManagement({ languages, languageOverrideEnabled }: { languages: Language[]; languageOverrideEnabled: boolean }) {
  const router = useRouter();
  const section = getSettingsSection("language-management");
  const [deactivateTarget, setDeactivateTarget] = useState<Language | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [newCode, setNewCode] = useState("");

  const added = new Set(languages.map((l) => l.code));
  const available = ELEVENLABS_LANGUAGES.filter((l) => !added.has(l.code));
  const customGreetings = languages.filter((l) => !l.builtInGreeting);

  const setActive = async (l: Language, active: boolean) => {
    setError(null);
    setBusy(l.id);
    try {
      const res = await postJson("/api/admin/languages/status", "POST", { id: l.id, active });
      setDeactivateTarget(null);
      if (!res.ok) return setError(res.data.error || "The configuration service returned an error.");
      setToast(`${l.label} ${active ? "activated" : "deactivated"}.`);
      router.refresh();
    } catch {
      setError("The configuration service couldn't be reached.");
    } finally {
      setBusy(null);
    }
  };

  const add = async () => {
    if (!newCode) return;
    setError(null);
    setWarning(null);
    setBusy("add");
    try {
      const res = await postJson("/api/admin/languages", "POST", { code: newCode });
      if (!res.ok) return setError(res.data.error || "The configuration service returned an error.");
      setToast(`${ELEVENLABS_LANGUAGES.find((l) => l.code === newCode)?.label ?? newCode} added.`);
      if (typeof res.data.warning === "string") setWarning(res.data.warning);
      setNewCode("");
      setAdding(false);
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
      banner={
        <>
          {error && <SaveFailureBanner message={error} />}
          {warning && <Notice tone="warning">{warning}</Notice>}
        </>
      }
    >
      <Card title="Default Language" description="English is the fallback language in application code for interviews, feedback and Practice Coach.">
        <select value={DEFAULT_LANGUAGE_CODE} disabled className={cn(fieldClass(), "max-w-xs")}>
          <option value={DEFAULT_LANGUAGE_CODE}>English (en)</option>
        </select>
        <div className="mt-2">
          <SourceBadge>Application code — not configurable</SourceBadge>
        </div>
      </Card>

      <Card
        title="Supported Languages"
        action={
          <button
            type="button"
            onClick={() => setAdding((v) => !v)}
            disabled={available.length === 0}
            className={cn("flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-muted disabled:opacity-50", FOCUS)}
          >
            <Plus className="size-3.5" /> Add Language
          </button>
        }
      >
        {adding && (
          <div className="mb-4 flex flex-col gap-2 rounded-xl border border-border bg-muted/20 p-3 sm:flex-row sm:items-center">
            <select value={newCode} onChange={(e) => setNewCode(e.target.value)} className={cn(fieldClass(), "sm:max-w-sm")} aria-label="Language to add">
              <option value="">Select a language supported by ElevenLabs…</option>
              {available.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.flag} {l.label} ({l.code})
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={add}
              disabled={!newCode || busy === "add"}
              className={cn("rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50", FOCUS)}
            >
              {busy === "add" ? "Adding…" : "Add"}
            </button>
          </div>
        )}
        <div className="overflow-x-auto rounded-xl border border-border">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead>
              <tr className="border-b border-border text-xs font-medium text-muted-foreground">
                <th className="px-4 py-2.5">Language</th>
                <th className="px-3 py-2.5">Code</th>
                <th className="px-3 py-2.5">Interview Greeting</th>
                <th className="px-3 py-2.5">Voice Support</th>
                <th className="px-3 py-2.5">Active</th>
                <th className="px-3 py-2.5">Default</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {languages.map((l) => {
                const voice = VOICE[l.voiceTier];
                return (
                  <tr key={l.id}>
                    <td className="px-4 py-2.5 font-medium text-foreground">
                      <span className="mr-1.5">{l.flag}</span>
                      {l.label}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-xs text-foreground/80">{l.code}</td>
                    <td className="px-3 py-2.5 text-xs">
                      {l.builtInGreeting ? (
                        <SourceBadge tone="success">Built-in</SourceBadge>
                      ) : l.greeting ? (
                        <SourceBadge tone="primary">Custom</SourceBadge>
                      ) : (
                        <SourceBadge tone="warning">Missing — greets in English</SourceBadge>
                      )}
                    </td>
                    <td className="px-3 py-2.5" title={voice.title}>
                      <SourceBadge tone={voice.tone}>{voice.label}</SourceBadge>
                    </td>
                    <td className="px-3 py-2.5">
                      <Switch
                        checked={l.active}
                        disabled={busy === l.id || (l.code === DEFAULT_LANGUAGE_CODE && l.active)}
                        label={`${l.label} active`}
                        onChange={() => (l.active ? setDeactivateTarget(l) : setActive(l, true))}
                      />
                    </td>
                    <td className="px-3 py-2.5 text-xs text-muted-foreground">{l.code === DEFAULT_LANGUAGE_CODE ? "Default" : "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      <Card title="Language Support Scope">
        <ul className="flex list-disc flex-col gap-1.5 pl-5 text-xs text-muted-foreground">
          <li>
            <span className="font-medium text-foreground">Application interface:</span> English only. No UI translation resources exist, so
            activating a language doesn&apos;t translate the interface.
          </li>
          <li>
            <span className="font-medium text-foreground">Interview, feedback & Practice Coach language:</span> active languages are offered in
            the candidate language pickers and passed to the AI workflows.
          </li>
          <li>
            <span className="font-medium text-foreground">Voice agent:</span> &quot;Voice Support&quot; reflects the ElevenLabs language list,
            not a test of the configured agent. Languages marked &quot;Eleven v3 only&quot; (including Bangla) speak correctly only if the
            interview agent uses a voice model that supports them — check the agent in the ElevenLabs dashboard. Study Room language override
            is {languageOverrideEnabled ? "enabled" : "disabled"} (NEXT_PUBLIC_ELEVENLABS_LANGUAGE_OVERRIDE_ENABLED).
          </li>
        </ul>
      </Card>

      {customGreetings.length > 0 && (
        <Card title="Interview Greetings" description="Spoken word for word when the interview call starts, for languages without a built-in greeting. Translated with Gemini when the language is added.">
          <div className="flex flex-col gap-2">
            {customGreetings.map((l) => (
              <GreetingEditor key={l.id} language={{ _id: l.id, code: l.code, label: l.label, flag: l.flag, greeting: l.greeting, roleFallback: l.roleFallback }} />
            ))}
          </div>
        </Card>
      )}

      {deactivateTarget && (
        <ConfirmDialog
          title={`Deactivate ${deactivateTarget.label}?`}
          description="Candidates will no longer be able to select this language for new interviews or Practice Coach. Existing records and the saved greeting are kept."
          tone="destructive"
          confirmLabel="Deactivate"
          busy={busy === deactivateTarget.id}
          onCancel={() => setDeactivateTarget(null)}
          onConfirm={() => setActive(deactivateTarget, false)}
        />
      )}
      {toast && <SaveToast message={toast} onClose={() => setToast(null)} />}
    </SettingsSection>
  );
}
