// Feature entitlement catalogue (M7).
//
// Pure TypeScript (no Convex server imports) - shared by Convex, the Next.js
// server (entitlement resolution/enforcement) and the admin UI.
//
// Responsibilities:
//   - Clerk Billing  : authoritative plans, prices, trials and subscriptions.
//   - This catalogue : which product capabilities can be entitled and how
//                      (stable ids, value kinds, units, enforcement status).
//   - SubscriptionPlanConfigTable : per-plan entitlement values.
//   - lib/entitlements.ts : effective entitlements of a signed-in user.
//
// Feature ids are stable - plan configurations store them. Never rename one;
// add a new id instead. Only capabilities that exist in VivaLoops are listed.

export type EntitlementKind = "boolean" | "limit" | "options" | "choice";

export type EntitlementFeature = {
  id: string;
  group: string;
  name: string;
  description: string;
  kind: EntitlementKind;
  // limit: what the number counts and over which window.
  unit?: string;
  period?: "billing_period" | "per_use" | "total";
  allowUnlimited?: boolean;
  // options / choice: allowed values (value = stored id).
  values?: { value: string; label: string }[];
  // true when a server-side check consumes this entitlement today.
  enforced: boolean;
  enforcedAt?: string;
};

export const ENTITLEMENT_FEATURES: EntitlementFeature[] = [
  {
    id: "interview.sessions",
    group: "AI Mock Interview",
    name: "Interview Sessions",
    description: "AI mock interviews a user can create per billing period.",
    kind: "limit",
    unit: "interviews",
    period: "billing_period",
    allowUnlimited: true,
    enforced: true,
    enforcedAt: "Create Interview (question generation)",
  },
  {
    id: "interview.levels",
    group: "AI Mock Interview",
    name: "Interview Levels",
    description: "Difficulty levels available when creating an interview.",
    kind: "options",
    values: [
      { value: "basic", label: "Basic" },
      { value: "medium", label: "Medium" },
      { value: "advanced", label: "Advanced" },
    ],
    enforced: true,
    enforcedAt: "Create Interview (question generation)",
  },
  {
    id: "interview.questions",
    group: "AI Mock Interview",
    name: "Number of Questions",
    description: "Maximum questions per interview (the Custom option allows any number).",
    kind: "limit",
    unit: "questions per interview",
    period: "per_use",
    allowUnlimited: true,
    enforced: true,
    enforcedAt: "Create Interview (question generation)",
  },
  {
    id: "interview.languages",
    group: "AI Mock Interview",
    name: "Language Availability",
    description: "Interview languages a user can choose.",
    kind: "choice",
    values: [
      { value: "english", label: "English only" },
      { value: "all", label: "All supported languages" },
    ],
    enforced: true,
    enforcedAt: "Create Interview (question generation)",
  },
  {
    id: "resume_match.analyses",
    group: "Resume & Jobs",
    name: "Resume-JD Matching",
    description: "Resume Match Analyzer analyses per billing period.",
    kind: "limit",
    unit: "analyses",
    period: "billing_period",
    allowUnlimited: true,
    // Not enforced: an analysis is only stored when the candidate saves it,
    // so there is no authoritative count of analyses run.
    enforced: false,
  },
  {
    id: "resumes.library",
    group: "Resume & Jobs",
    name: "Resume Uploads",
    description: "Resumes a user can keep in their resume library.",
    kind: "limit",
    unit: "resumes",
    period: "total",
    allowUnlimited: true,
    enforced: false,
  },
  {
    id: "job_matching.listings",
    group: "Resume & Jobs",
    name: "Job Listings",
    description: "Matched job listings shown to a user.",
    kind: "limit",
    unit: "listings",
    period: "total",
    allowUnlimited: true,
    enforced: false,
  },
  {
    id: "practice_coach.sessions",
    group: "Practice & Learning",
    name: "Practice Coach",
    description: "Practice Coach scripts a user can generate per billing period.",
    kind: "limit",
    unit: "scripts",
    period: "billing_period",
    allowUnlimited: true,
    enforced: false,
  },
  {
    id: "study_planner",
    group: "Practice & Learning",
    name: "Study Planner",
    description: "AI study plan generation and learning-resource discovery.",
    kind: "boolean",
    enforced: true,
    enforcedAt: "Study Planner (AI generation, task resources)",
  },
  {
    id: "study_room",
    group: "Practice & Learning",
    name: "AI Study Room",
    description: "AI Study Room tutor sessions.",
    kind: "boolean",
    enforced: false,
  },
  {
    id: "study_room.tools",
    group: "Practice & Learning",
    name: "Study Room Tools",
    description: "Whiteboard, code and notes tools inside the AI Study Room.",
    kind: "boolean",
    enforced: false,
  },
  {
    id: "question_bank",
    group: "Practice & Learning",
    name: "Question Bank",
    description: "AI Question Bank collection and answer generation.",
    kind: "boolean",
    enforced: true,
    enforcedAt: "AI Question Bank (generate questions, generate answers)",
  },
  {
    id: "question_bank.levels",
    group: "Practice & Learning",
    name: "Question Bank Levels",
    description: "Question difficulties available in the AI Question Bank.",
    kind: "options",
    values: [
      { value: "beginner", label: "Beginner" },
      { value: "intermediate", label: "Intermediate" },
      { value: "advanced", label: "Advanced" },
    ],
    enforced: false,
  },
];

const FEATURE_INDEX = new Map(ENTITLEMENT_FEATURES.map((f) => [f.id, f]));

export function getEntitlementFeature(id: string) {
  return FEATURE_INDEX.get(id);
}

/* ------------------------------ Stored values ----------------------------- */

// One stored entitlement value. Absent features are "not configured".
//   enabled=false               -> Unavailable
//   kind limit, limit=null      -> Unlimited
//   kind limit, limit=n         -> at most n
//   kind options, values=[...]  -> allowed values
//   kind choice, values=[one]   -> selected value
export type EntitlementValue = {
  feature: string;
  enabled: boolean;
  limit?: number | null;
  values?: string[];
};

export const MAX_LIMIT = 1_000_000;

// Validates and normalises entitlement values. Returns field errors keyed by
// feature id (empty when valid). Unknown features are rejected.
export function normalizeEntitlements(input: readonly EntitlementValue[]) {
  const errors: Record<string, string> = {};
  const out: EntitlementValue[] = [];
  const seen = new Set<string>();
  for (const e of input) {
    const f = FEATURE_INDEX.get(e.feature);
    if (!f) {
      errors[e.feature] = "Unknown feature.";
      continue;
    }
    if (seen.has(f.id)) continue;
    seen.add(f.id);
    if (!e.enabled) {
      out.push({ feature: f.id, enabled: false });
      continue;
    }
    if (f.kind === "boolean") {
      out.push({ feature: f.id, enabled: true });
    } else if (f.kind === "limit") {
      if (e.limit === null || e.limit === undefined) {
        if (!f.allowUnlimited) errors[f.id] = "Enter a limit.";
        else out.push({ feature: f.id, enabled: true, limit: null });
      } else if (!Number.isInteger(e.limit) || e.limit < 0 || e.limit > MAX_LIMIT) {
        errors[f.id] = `Enter a whole number between 0 and ${MAX_LIMIT.toLocaleString()}.`;
      } else {
        out.push({ feature: f.id, enabled: true, limit: e.limit });
      }
    } else {
      const allowed = new Set((f.values ?? []).map((v) => v.value));
      const values = Array.from(new Set((e.values ?? []).filter((v) => allowed.has(v))));
      if (values.length === 0) errors[f.id] = "Select at least one option.";
      else if (f.kind === "choice" && values.length > 1) errors[f.id] = "Select one option.";
      else out.push({ feature: f.id, enabled: true, values: (f.values ?? []).map((v) => v.value).filter((v) => values.includes(v)) });
    }
  }
  return { entitlements: out, errors };
}

// Display text for a stored value (matrix / directory / details).
export function describeEntitlement(f: EntitlementFeature, e: EntitlementValue | undefined) {
  if (!e) return "Not configured";
  if (!e.enabled) return "Unavailable";
  if (f.kind === "boolean") return "Enabled";
  if (f.kind === "limit") return e.limit === null || e.limit === undefined ? "Unlimited" : `${e.limit.toLocaleString()} ${f.unit ?? ""}`.trim();
  const labels = (f.values ?? []).filter((v) => e.values?.includes(v.value)).map((v) => v.label);
  return labels.length ? labels.join(" + ") : "—";
}

/* ----------------------------- Plan classification ------------------------ */

export const PLAN_TYPES = ["Free Tier", "Paid", "Enterprise"] as const;
export const TARGET_CUSTOMERS = ["Individual", "Team", "Enterprise"] as const;
export const PLAN_KEY_RE = /^[a-z0-9][a-z0-9_-]{1,49}$/;
