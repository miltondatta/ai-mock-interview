import { api } from "@/convex/_generated/api";
import { getConvexClient } from "@/lib/adminAuth";
import { listClerkPlans } from "@/lib/adminPlans";
import { getSystemHealth, type HealthState } from "@/lib/systemHealth";

// Server-side helpers for the read-only Settings sections (M10).
//
// Only the presence of an environment variable is ever reported - values of
// keys/secrets are never read into a response. Model identifiers are not
// secrets and are shown so administrators can see what is configured.

export type EnvVarStatus = { name: string; set: boolean };

export function envStatus(...names: string[]): EnvVarStatus[] {
  return names.map((name) => ({ name, set: !!process.env[name]?.trim() }));
}

/* ------------------------------ AI Configuration ------------------------------ */

const DEFAULT_GEMINI_MODEL = "gemini-2.5-flash"; // default in utils/*/geminiClient.ts

export type AiFeature = {
  feature: string;
  provider: string;
  model: string; // model id, or where it is configured
  modelSource: string; // "Environment variable X" / "Default in application code" / ...
  prompts: string; // where prompts/behaviour are defined
  credentials: EnvVarStatus[];
};

function geminiModel(envName: string) {
  const value = process.env[envName]?.trim();
  return value
    ? { model: value, modelSource: `Environment variable ${envName}` }
    : { model: DEFAULT_GEMINI_MODEL, modelSource: `Default in application code (${envName} not set)` };
}

export function getAiConfiguration(): AiFeature[] {
  const gemini = envStatus("GEMINI_API_KEY");
  return [
    {
      feature: "Interview question generation",
      provider: "n8n workflow",
      model: "Configured inside the n8n workflow",
      modelSource: "n8n webhook generate-interview-question",
      prompts: "n8n workflow",
      credentials: [],
    },
    {
      feature: "Interview feedback & review",
      provider: "n8n workflow",
      model: "Configured inside the n8n workflow",
      modelSource: "n8n webhook generate_feedback",
      prompts: "n8n workflow",
      credentials: [],
    },
    {
      feature: "Live voice interview",
      provider: "ElevenLabs agent",
      model: "Configured on the ElevenLabs agent",
      modelSource: "ELEVENLABS_AGENT_ID",
      prompts: "ElevenLabs agent system prompt (first message from application code)",
      credentials: envStatus("ELEVENLABS_API_KEY", "ELEVENLABS_AGENT_ID"),
    },
    {
      feature: "Video interview",
      provider: "Tavus",
      model: "Configured on the Tavus persona",
      modelSource: "TAVUS_PERSONA_ID",
      prompts: "Tavus persona",
      credentials: envStatus("TAVUS_API_KEY", "TAVUS_PERSONA_ID"),
    },
    {
      feature: "Practice Coach",
      provider: "n8n workflow + ElevenLabs",
      model: "Configured inside the n8n workflow",
      modelSource: "n8n webhook practice_coach",
      prompts: "n8n workflow",
      credentials: envStatus("ELEVENLABS_API_KEY", "ELEVENLABS_PRACTICE_COACH_AGENT_ID"),
    },
    {
      feature: "Resume–job match analysis",
      provider: "n8n workflow",
      model: "Configured inside the n8n workflow",
      modelSource: "n8n webhook resume-job-match",
      prompts: "n8n workflow",
      credentials: [],
    },
    { feature: "AI Question Bank", provider: "Google Gemini", ...geminiModel("GEMINI_QUESTION_BANK_MODEL"), prompts: "Application code", credentials: gemini },
    { feature: "Study Planner", provider: "Google Gemini", ...geminiModel("GEMINI_STUDY_PLANNER_MODEL"), prompts: "Application code", credentials: gemini },
    { feature: "AI Study Room summaries", provider: "Google Gemini", ...geminiModel("GEMINI_STUDY_ROOM_MODEL"), prompts: "Application code", credentials: gemini },
    { feature: "Profile import from resume", provider: "Google Gemini", ...geminiModel("GEMINI_PROFILE_IMPORT_MODEL"), prompts: "Application code", credentials: gemini },
    { feature: "Interview greeting translation", provider: "Google Gemini", ...geminiModel("GEMINI_MODEL"), prompts: "Application code", credentials: gemini },
  ];
}

/* -------------------------------- Integrations -------------------------------- */

export type IntegrationStatus = "Connected" | "Degraded" | "Error" | "Not configured" | "Not monitored";

export type Integration = {
  id: string;
  name: string;
  category: string;
  description: string;
  status: IntegrationStatus;
  statusDetail: string;
  credentials: EnvVarStatus[];
  lastChecked: number | null;
  lastSync: { at: number; label: string } | null;
};

const STATUS_FROM_HEALTH: Record<HealthState, IntegrationStatus> = {
  Operational: "Connected",
  Degraded: "Degraded",
  Down: "Error",
  "Not configured": "Not configured",
  "Not monitored": "Not monitored",
};

// Integrations the application really uses. Connection status comes from the
// System Health live checks (M9, cached 60 s) - configured credentials alone
// are never reported as a healthy connection.
export async function getIntegrations(token: string) {
  let health: Awaited<ReturnType<typeof getSystemHealth>> | null = null;
  let healthError: string | null = null;
  try {
    health = await getSystemHealth(token);
  } catch (e) {
    const data = (e as { data?: { code?: string } })?.data;
    healthError =
      data?.code === "FORBIDDEN"
        ? "Connection status needs the System Health permission (system_health.view)."
        : "Connection checks couldn't run. Configuration status is still shown.";
  }
  const svc = (id: string) => health?.services.find((s) => s.id === id) ?? null;
  const from = (id: string, fallbackDetail: string): Pick<Integration, "status" | "statusDetail" | "lastChecked"> => {
    const s = svc(id);
    if (!s) return { status: "Not monitored", statusDetail: fallbackDetail, lastChecked: null };
    return {
      status: STATUS_FROM_HEALTH[s.state],
      statusDetail: s.error ? `${s.detail} (${s.error})` : s.detail,
      lastChecked: s.recorded ? health!.checkedAt : null,
    };
  };
  const notMonitored = (detail: string) => ({ status: "Not monitored" as const, statusDetail: detail, lastChecked: null });

  const jobSyncAt = (health?.jobSync ?? []).reduce<number | null>((max, r) => {
    const at = r.finishedAt ?? r.startedAt;
    return at && (!max || at > max) ? at : max;
  }, null);

  const integrations: Integration[] = [
    {
      id: "clerk",
      name: "Clerk",
      category: "Authentication",
      description: "Candidate sign-in, sessions, user management and invitations. (The admin panel uses its own login.)",
      ...from("auth", "Not checked"),
      credentials: envStatus("CLERK_SECRET_KEY", "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY"),
      lastSync: null,
    },
    {
      id: "clerk-billing",
      name: "Clerk Billing",
      category: "Payments & Subscriptions",
      description: "Subscription plans, checkout and customer subscriptions.",
      ...from("billing", "Not checked"),
      credentials: envStatus("CLERK_SECRET_KEY"),
      lastSync: null,
    },
    {
      id: "convex",
      name: "Convex",
      category: "Database & Backend",
      description: "Primary application database, server functions, scheduled jobs and file storage.",
      ...from("db", "Not checked"),
      credentials: envStatus("NEXT_PUBLIC_CONVEX_URL"),
      lastSync: null,
    },
    {
      id: "elevenlabs",
      name: "ElevenLabs",
      category: "Voice",
      description: "Conversational voice agents for interviews, Practice Coach and the Study Room tutor.",
      ...from("voice", "Not checked"),
      credentials: envStatus("ELEVENLABS_API_KEY", "ELEVENLABS_AGENT_ID", "ELEVENLABS_PRACTICE_COACH_AGENT_ID", "ELEVENLABS_STUDY_ROOM_AGENT_ID"),
      lastSync: null,
    },
    {
      id: "gemini",
      name: "Google Gemini",
      category: "AI",
      description: "Question Bank, Study Planner, Study Room summaries, profile import and greeting translation.",
      ...from("ai", "Not checked"),
      credentials: envStatus("GEMINI_API_KEY"),
      lastSync: null,
    },
    {
      id: "n8n",
      name: "n8n",
      category: "Workflow Automation",
      description: "Interview question generation, feedback, Practice Coach, resume match and job sync workflows.",
      ...from("workflow", "Not checked"),
      // Webhook URLs are defined in application code; no credential variable.
      credentials: [],
      lastSync: jobSyncAt ? { at: jobSyncAt, label: "Latest job sync run" } : null,
    },
    {
      id: "tavus",
      name: "Tavus",
      category: "Video",
      description: "Conversational video interviews.",
      ...from("video", "Not checked"),
      credentials: envStatus("TAVUS_API_KEY", "TAVUS_PERSONA_ID"),
      lastSync: null,
    },
    {
      id: "imagekit",
      name: "ImageKit",
      category: "Media & Storage",
      description: "Resume library files and Practice Coach audio.",
      ...from("storage", "Not checked"),
      credentials: envStatus("IMAGEKIT_URL_PUBLIC_KEY", "IMAGEKIT_URL_PRIVATE_KEY", "IMAGEKIT_URL_ENDPOINT"),
      lastSync: null,
    },
    {
      id: "piston",
      name: "Piston",
      category: "Code Execution",
      description: "Runs code from the Study Room code editor.",
      ...notMonitored("No health check exists for the code execution service."),
      credentials: envStatus("PISTON_API_URL"),
      lastSync: null,
    },
    {
      id: "youtube",
      name: "YouTube Data API",
      category: "Learning Resources",
      description: "Video resource discovery for Study Planner tasks.",
      ...notMonitored("No health check exists for the YouTube Data API."),
      credentials: envStatus("YOUTUBE_API_KEY"),
      lastSync: null,
    },
    {
      id: "email",
      name: "Email provider",
      category: "Email & Notifications",
      description: "No outbound email or notification service is integrated. Invitation emails are sent by Clerk.",
      status: "Not configured",
      statusDetail: "Not integrated",
      credentials: [],
      lastChecked: null,
      lastSync: null,
    },
  ];

  return { integrations, checkedAt: health?.checkedAt ?? null, cached: health?.cached ?? false, healthError };
}

/* ---------------------------------- Storage ---------------------------------- */

export type ImageKitUsage =
  | { available: true; storageBytes: number | null; bandwidthBytes: number | null; startDate: string; endDate: string }
  | { available: false; reason: string };

// ImageKit account usage (read-only Accounts API, last 30 days). Returns an
// unavailable state instead of guessing when the call can't be made.
export async function getImageKitUsage(): Promise<ImageKitUsage> {
  const privateKey = process.env.IMAGEKIT_URL_PRIVATE_KEY?.trim();
  if (!privateKey) return { available: false, reason: "ImageKit keys are not set." };
  const end = new Date();
  const start = new Date(end.getTime() - 29 * 24 * 60 * 60 * 1000);
  const fmt = (d: Date) => d.toISOString().slice(0, 10);
  try {
    const res = await fetch(
      `https://api.imagekit.io/v1/accounts/usage?startDate=${fmt(start)}&endDate=${fmt(end)}`,
      {
        headers: { Authorization: `Basic ${Buffer.from(`${privateKey}:`).toString("base64")}` },
        cache: "no-store",
        signal: AbortSignal.timeout(8000),
      }
    );
    if (!res.ok) return { available: false, reason: `ImageKit usage API returned HTTP ${res.status}.` };
    const data = (await res.json()) as Record<string, unknown>;
    const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
    return {
      available: true,
      storageBytes: num(data.mediaLibraryStorageBytes),
      bandwidthBytes: num(data.bandwidthBytes),
      startDate: fmt(start),
      endDate: fmt(end),
    };
  } catch {
    return { available: false, reason: "ImageKit usage couldn't be retrieved." };
  }
}

export async function getStorageOverview(token: string) {
  const [stats, imagekit] = await Promise.all([
    getConvexClient().query(api.adminSettings.AdminGetStorageStats, { token }),
    getImageKitUsage(),
  ]);
  return { stats, imagekit, imagekitConfigured: envStatus("IMAGEKIT_URL_PUBLIC_KEY", "IMAGEKIT_URL_PRIVATE_KEY", "IMAGEKIT_URL_ENDPOINT") };
}

/* --------------------------- Subscription settings --------------------------- */

export type BillingSummary =
  | {
      available: true;
      currencies: string[];
      defaultPlan: string | null;
      plans: { name: string; payer: string; visible: boolean; trialDays: number | null; cycles: string }[];
    }
  | { available: false; reason: string };

// Global billing facts read from Clerk Billing (the authoritative source).
export async function getBillingSummary(): Promise<BillingSummary> {
  if (!process.env.CLERK_SECRET_KEY) return { available: false, reason: "CLERK_SECRET_KEY is not set." };
  try {
    const plans = await listClerkPlans();
    const currencies = Array.from(
      new Set(plans.flatMap((p) => [p.fee?.currency, p.annualFee?.currency]).filter((c): c is string => !!c).map((c) => c.toUpperCase()))
    );
    const defaultPlan = plans.find((p) => p.isDefault && p.forPayerType === "user")?.name ?? null;
    return {
      available: true,
      currencies,
      defaultPlan,
      plans: plans.map((p) => ({
        name: p.name,
        payer: p.forPayerType === "org" ? "Organization" : "User",
        visible: p.publiclyVisible,
        trialDays: p.freeTrialEnabled ? p.freeTrialDays : null,
        cycles: p.annualFee && p.annualFee.amount > 0 ? "Monthly or annual" : p.hasBaseFee ? "Monthly" : "Free",
      })),
    };
  } catch {
    return { available: false, reason: "Clerk Billing plans couldn't be loaded." };
  }
}
