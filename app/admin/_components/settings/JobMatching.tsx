"use client";

import React, { useState } from "react";
import { History } from "lucide-react";
import { cn } from "@/lib/utils";
import SettingsSection, { useSettingsForm } from "./SettingsSection";
import { Card, Field, Notice, ReadOnlyRow, SourceBadge, ToggleRow, fieldClass, postJson } from "./ui";
import { getSettingsSection } from "./sections";
import { formatDateTime } from "../../_lib/format";

type Config = {
  minimumMatchScore: number;
  requireIsMatch: boolean;
  maxRecommendationsPerCandidate: 60 | 70 | 75;
  recommendationSortOrder: "score_desc" | "newest_first";
  reevaluateAfterProfileUpdate: boolean;
  automaticJobSyncEnabled: boolean;
};

type FormValues = {
  minimumMatchScore: string;
  requireIsMatch: boolean;
  maxRecommendationsPerCandidate: string;
  recommendationSortOrder: string;
  reevaluateAfterProfileUpdate: boolean;
  automaticJobSyncEnabled: boolean;
};

type AuditEntry = { id: string; changedAt: number; adminUsername: string; settingKey: string; previousValue: unknown; newValue: unknown };

const TABS = ["Matching Parameters", "Matching Thresholds", "Matching Preferences", "Configuration Management"] as const;
const SORT_LABELS: Record<string, string> = { score_desc: "Match Score (High to Low)", newest_first: "Posting Date (Newest First)" };
const FIELD_TAB: Record<string, (typeof TABS)[number]> = {
  automaticJobSyncEnabled: "Matching Parameters",
  reevaluateAfterProfileUpdate: "Matching Parameters",
  minimumMatchScore: "Matching Thresholds",
  requireIsMatch: "Matching Thresholds",
  maxRecommendationsPerCandidate: "Matching Preferences",
  recommendationSortOrder: "Matching Preferences",
};

function validate(f: FormValues) {
  const errors: Record<string, string> = {};
  const score = Number(f.minimumMatchScore);
  if (f.minimumMatchScore.trim() === "") errors.minimumMatchScore = "This field is required.";
  else if (!Number.isInteger(score) || score < 0 || score > 100) errors.minimumMatchScore = "Must be a whole number between 0 and 100.";
  if (!["60", "70", "75"].includes(f.maxRecommendationsPerCandidate)) errors.maxRecommendationsPerCandidate = "Choose 60, 70 or 75.";
  if (!(f.recommendationSortOrder in SORT_LABELS)) errors.recommendationSortOrder = "Choose a supported sort order.";
  return errors;
}

const show = (v: unknown) => (typeof v === "string" && SORT_LABELS[v] ? SORT_LABELS[v] : JSON.stringify(v));

// Job Matching Configuration (M10, approved design bright-village-6274) on
// the existing jobMatchingConfig backend. Not a separate matching engine.
export default function JobMatching({ config, audit }: { config: Config; audit: AuditEntry[] }) {
  const section = getSettingsSection("job-matching");
  const [tab, setTab] = useState<(typeof TABS)[number]>("Matching Parameters");
  const form = useSettingsForm<FormValues>({
    initial: {
      minimumMatchScore: String(config.minimumMatchScore),
      requireIsMatch: config.requireIsMatch,
      maxRecommendationsPerCandidate: String(config.maxRecommendationsPerCandidate),
      recommendationSortOrder: config.recommendationSortOrder,
      reevaluateAfterProfileUpdate: config.reevaluateAfterProfileUpdate,
      automaticJobSyncEnabled: config.automaticJobSyncEnabled,
    },
    validate: (f) => {
      const errors = validate(f);
      const first = Object.keys(errors)[0];
      if (first && FIELD_TAB[first]) setTab(FIELD_TAB[first]);
      return errors;
    },
    submit: (f) =>
      postJson("/api/admin/job-matching-config", "POST", {
        minimumMatchScore: Number(f.minimumMatchScore),
        requireIsMatch: f.requireIsMatch,
        maxRecommendationsPerCandidate: Number(f.maxRecommendationsPerCandidate),
        recommendationSortOrder: f.recommendationSortOrder,
        reevaluateAfterProfileUpdate: f.reevaluateAfterProfileUpdate,
        automaticJobSyncEnabled: f.automaticJobSyncEnabled,
      }),
    sectionName: "Job Matching Configuration",
    confirm: {
      title: "Save Job Matching Configuration?",
      description: "These parameters affect candidate recommendations platform-wide. Every changed value is recorded in the change history.",
    },
  });
  const { values, set, fieldErrors: e } = form;
  const storedOnly = <SourceBadge tone="warning">Stored — not yet applied to matching</SourceBadge>;

  return (
    <SettingsSection
      title={section.name}
      description={section.description}
      dirty={form.dirty}
      saving={form.saving}
      onSave={form.requestSave}
      onCancel={form.cancel}
      banner={form.banner}
    >
      <div role="tablist" className="flex flex-wrap gap-1 rounded-xl border border-border bg-muted/30 p-1">
        {TABS.map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
            className={cn(
              "rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors",
              tab === t ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
            )}
          >
            {t}
          </button>
        ))}
      </div>

      {tab === "Matching Parameters" && (
        <Card title="Matching Parameters">
          <div className="flex flex-col divide-y divide-border">
            <ToggleRow
              title="automaticJobSyncEnabled"
              description="Automatically sync provider jobs and refresh candidate matches. When off, scheduled/automatic sync requests (including n8n) don't start a provider sync; manual sync stays available."
              checked={values.automaticJobSyncEnabled}
              onChange={() => set("automaticJobSyncEnabled", !values.automaticJobSyncEnabled)}
              note={<SourceBadge tone="success">Enforced</SourceBadge>}
            />
            <ToggleRow
              title="reevaluateAfterProfileUpdate"
              description="Re-evaluate jobs after relevant candidate profile updates, reusing stored jobs."
              checked={values.reevaluateAfterProfileUpdate}
              onChange={() => set("reevaluateAfterProfileUpdate", !values.reevaluateAfterProfileUpdate)}
              note={storedOnly}
            />
            <ReadOnlyRow
              label="Sync Frequency"
              value="Triggered by the n8n job sync workflow; candidate matching runs daily at 01:00 UTC"
              source="n8n schedule + convex/crons.ts"
            />
          </div>
        </Card>
      )}

      {tab === "Matching Thresholds" && (
        <Card title="Matching Thresholds">
          <Field label="minimumMatchScore (%)" error={e.minimumMatchScore} hint="Jobs scoring below this are excluded from candidate recommendations." className="max-w-xs">
            <input
              type="number"
              min={0}
              max={100}
              value={values.minimumMatchScore}
              onChange={(ev) => set("minimumMatchScore", ev.target.value)}
              className={fieldClass(e.minimumMatchScore)}
            />
          </Field>
          <div className="mt-4 border-t border-border">
            <ToggleRow
              title="requireIsMatch"
              description="A job must satisfy both the minimum score and the matcher's isMatch flag. When off, the score alone decides."
              checked={values.requireIsMatch}
              onChange={() => set("requireIsMatch", !values.requireIsMatch)}
            />
          </div>
          <div className="mt-1">{storedOnly}</div>
        </Card>
      )}

      {tab === "Matching Preferences" && (
        <Card title="Matching Preferences">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="maxRecommendationsPerCandidate" error={e.maxRecommendationsPerCandidate} hint="Per candidate; never padded with lower-scoring jobs.">
              <select value={values.maxRecommendationsPerCandidate} onChange={(ev) => set("maxRecommendationsPerCandidate", ev.target.value)} className={fieldClass(e.maxRecommendationsPerCandidate)}>
                <option value="60">60</option>
                <option value="70">70</option>
                <option value="75">75</option>
              </select>
            </Field>
            <Field label="recommendationSortOrder" error={e.recommendationSortOrder}>
              <select value={values.recommendationSortOrder} onChange={(ev) => set("recommendationSortOrder", ev.target.value)} className={fieldClass(e.recommendationSortOrder)}>
                {Object.entries(SORT_LABELS).map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <div className="mt-3">{storedOnly}</div>
        </Card>
      )}

      {tab === "Configuration Management" && (
        <Card
          title={
            <span className="flex items-center gap-1.5">
              <History className="size-4" /> Configuration Change History
            </span>
          }
          description="Every change to this configuration, newest first. These entries also appear in Activity & Audit Logs."
        >
          {audit.length === 0 ? (
            <p className="text-sm text-muted-foreground">No changes have been made yet.</p>
          ) : (
            <ol className="flex flex-col gap-3 border-l border-border pl-4">
              {audit.map((a) => (
                <li key={a.id} className="relative text-xs">
                  <span className="absolute -left-[21px] top-1 size-2 rounded-full bg-primary" aria-hidden="true" />
                  <p className="font-mono font-medium text-foreground">
                    {a.settingKey}: {show(a.previousValue)} → {show(a.newValue)}
                  </p>
                  <p className="text-muted-foreground">
                    {a.adminUsername} · {formatDateTime(a.changedAt)}
                  </p>
                </li>
              ))}
            </ol>
          )}
        </Card>
      )}

      <Notice>
        Changes apply immediately with no redeploy. Today only automaticJobSyncEnabled changes runtime behaviour; the other values are
        validated, stored and audited for the matching pipeline to read.
      </Notice>
      {form.overlays}
    </SettingsSection>
  );
}
