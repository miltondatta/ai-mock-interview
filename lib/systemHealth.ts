import { clerkClient } from "@clerk/nextjs/server";
import ImageKit from "imagekit";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import { getConvexClient } from "@/lib/adminAuth";

// System Health checks (M9), server side only.
//
// Each check makes one lightweight, authenticated, read-only request to the
// provider the application really uses (no writes, no webhook triggers, no
// cost-incurring calls). Checks run only when an administrator opens or
// refreshes System Health: results are cached for 60 s and a manual refresh
// is throttled to one per 30 s - no background polling. Secrets are read
// from the environment and never returned; errors are reduced to an HTTP
// status or a generic reason. Services without a reliable signal are
// reported as "Not monitored" / "Not configured", never as healthy.

export type HealthState = "Operational" | "Degraded" | "Down" | "Not monitored" | "Not configured";

export type ServiceHealth = {
  id: string;
  name: string;
  description: string;
  state: HealthState;
  responseMs: number | null;
  detail: string;
  error: string | null;
  checks30d: { total: number; passed: number } | null;
  lastFailure: { at: number; status: string; error: string | null } | null;
  recorded: boolean; // live check whose result is stored
};

const TIMEOUT_MS = 8000;
const SLOW_MS = 3000;
const CACHE_MS = 60 * 1000;
const REFRESH_MIN_MS = 30 * 1000;
// n8n instance the app's webhooks point to (app/api/generate-interview-questions,
// app/api/interview/end). /healthz is n8n's built-in health endpoint.
const N8N_ORIGIN = "https://n8n.vistechsolutions.online";

type CheckResult = { state: HealthState; responseMs: number | null; detail: string; error: string | null };

function withTimeout<T>(p: Promise<T>): Promise<T> {
  return Promise.race([p, new Promise<T>((_, reject) => setTimeout(() => reject(new Error("timeout")), TIMEOUT_MS))]);
}

function reason(e: unknown) {
  const status = (e as { status?: number; statusCode?: number })?.status ?? (e as { statusCode?: number })?.statusCode;
  if (status) return `HTTP ${status}`;
  if (e instanceof Error && e.message === "timeout") return `No response within ${TIMEOUT_MS / 1000} s`;
  return "Request failed";
}

async function timed(fn: () => Promise<void>, okDetail: string): Promise<CheckResult> {
  const start = Date.now();
  try {
    await withTimeout(fn());
    const ms = Date.now() - start;
    return {
      state: ms > SLOW_MS ? "Degraded" : "Operational",
      responseMs: ms,
      detail: ms > SLOW_MS ? `Responded slowly (over ${SLOW_MS / 1000} s)` : okDetail,
      error: null,
    };
  } catch (e) {
    const err = reason(e);
    return { state: "Down", responseMs: null, detail: "Check failed", error: err };
  }
}

async function httpCheck(url: string, headers: Record<string, string>, okDetail: string) {
  return timed(async () => {
    const res = await fetch(url, { headers, cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) throw Object.assign(new Error("http"), { status: res.status });
  }, okDetail);
}

const notConfigured = (detail: string): CheckResult => ({ state: "Not configured", responseMs: null, detail, error: null });

type Definition = { id: string; name: string; description: string; live: boolean; run: () => Promise<CheckResult> };

function definitions(convexMs: { value: number | null; error: string | null }): Definition[] {
  const env = process.env;
  return [
    {
      id: "app",
      name: "Application Availability",
      description: "Next.js application server (candidate + admin surfaces)",
      live: false,
      run: async () => ({
        state: "Operational",
        responseMs: null,
        detail: "Served this status request. External uptime isn't monitored.",
        error: null,
      }),
    },
    {
      id: "auth",
      name: "Authentication Integration",
      description: "Clerk sign-in, sessions and user management",
      live: true,
      run: async () =>
        env.CLERK_SECRET_KEY
          ? timed(async () => {
              await (await clerkClient()).users.getCount();
            }, "Clerk Backend API reachable")
          : notConfigured("CLERK_SECRET_KEY is not set"),
    },
    {
      id: "db",
      name: "Database Connectivity",
      description: "Primary Convex deployment",
      live: true,
      run: async () =>
        convexMs.error
          ? { state: "Down", responseMs: null, detail: "Query failed", error: convexMs.error }
          : {
              state: (convexMs.value ?? 0) > SLOW_MS ? "Degraded" : "Operational",
              responseMs: convexMs.value,
              detail: "Convex query round trip",
              error: null,
            },
    },
    {
      id: "billing",
      name: "Payment & Subscription Provider",
      description: "Clerk Billing (plans and subscriptions)",
      live: true,
      run: async () =>
        env.CLERK_SECRET_KEY
          ? timed(async () => {
              await (await clerkClient()).billing.getPlanList({ payerType: "user", limit: 1 });
            }, "Clerk Billing plans readable")
          : notConfigured("CLERK_SECRET_KEY is not set"),
    },
    {
      id: "ai",
      name: "AI Service Status",
      description: "Google Gemini (interview, study and question generation)",
      live: true,
      run: async () =>
        env.GEMINI_API_KEY
          ? httpCheck("https://generativelanguage.googleapis.com/v1beta/models?pageSize=1", { "x-goog-api-key": env.GEMINI_API_KEY }, "Gemini API reachable")
          : notConfigured("GEMINI_API_KEY is not set"),
    },
    {
      id: "voice",
      name: "Voice Service Status",
      description: "ElevenLabs conversational voice agents",
      live: true,
      run: async () => {
        if (!env.ELEVENLABS_API_KEY) return notConfigured("ELEVENLABS_API_KEY is not set");
        const url = env.ELEVENLABS_AGENT_ID
          ? `https://api.elevenlabs.io/v1/convai/agents/${encodeURIComponent(env.ELEVENLABS_AGENT_ID)}`
          : "https://api.elevenlabs.io/v1/models";
        return httpCheck(url, { "xi-api-key": env.ELEVENLABS_API_KEY }, env.ELEVENLABS_AGENT_ID ? "Interview agent reachable" : "ElevenLabs API reachable");
      },
    },
    {
      id: "video",
      name: "Video Interview Service",
      description: "Tavus conversational video",
      live: true,
      run: async () =>
        env.TAVUS_API_KEY
          ? httpCheck("https://tavusapi.com/v2/personas?limit=1", { "x-api-key": env.TAVUS_API_KEY }, "Tavus API reachable")
          : notConfigured("TAVUS_API_KEY is not set"),
    },
    {
      id: "workflow",
      name: "Workflow Integration Status",
      description: "n8n automation (question generation, feedback, practice coach)",
      live: true,
      run: async () => {
        const result = await httpCheck(`${N8N_ORIGIN}/healthz`, {}, "n8n health endpoint OK");
        // A 404 means the instance answered but its health endpoint is
        // disabled - no reliable signal, so don't claim either way.
        if (result.error === "HTTP 404") {
          return { state: "Not monitored", responseMs: null, detail: "The n8n health endpoint isn't enabled", error: null };
        }
        return result;
      },
    },
    {
      id: "storage",
      name: "Storage Status",
      description: "ImageKit (resumes, audio and media)",
      live: true,
      run: async () => {
        if (!env.IMAGEKIT_URL_PUBLIC_KEY || !env.IMAGEKIT_URL_PRIVATE_KEY || !env.IMAGEKIT_URL_ENDPOINT) return notConfigured("ImageKit keys are not set");
        const ik = new ImageKit({
          publicKey: env.IMAGEKIT_URL_PUBLIC_KEY,
          privateKey: env.IMAGEKIT_URL_PRIVATE_KEY,
          urlEndpoint: env.IMAGEKIT_URL_ENDPOINT,
        });
        return timed(async () => {
          await ik.listFiles({ limit: 1 });
        }, "ImageKit API reachable");
      },
    },
    {
      id: "email",
      name: "Email & Notifications",
      description: "Outbound email / notification service",
      live: false,
      run: async () =>
        notConfigured("No email or notification service is integrated (invitation emails are sent by Clerk)"),
    },
  ];
}

type Snapshot = Awaited<ReturnType<typeof runChecks>>;
let cache: Snapshot | null = null;

async function runChecks(token: string) {
  const convex = getConvexClient();
  const ids = definitions({ value: null, error: null }).filter((d) => d.live).map((d) => d.id);

  // The context query doubles as the Convex connectivity check.
  const start = Date.now();
  let context: FunctionReturnType<typeof api.systemHealth.AdminGetHealthContext> | null = null;
  let convexError: string | null = null;
  try {
    context = await withTimeout(convex.query(api.systemHealth.AdminGetHealthContext, { token, services: ids }));
  } catch (e) {
    // Authorization errors must surface, not be reported as an outage.
    const data = (e as { data?: { code?: string } })?.data;
    if (data?.code === "FORBIDDEN" || (e instanceof Error && e.message.includes("Unauthorized"))) throw e;
    convexError = reason(e);
  }
  const convexMs = { value: convexError ? null : Date.now() - start, error: convexError };

  const defs = definitions(convexMs);
  const results = await Promise.all(defs.map(async (d) => ({ d, r: await d.run().catch((e) => ({ state: "Down" as HealthState, responseMs: null, detail: "Check failed", error: reason(e) })) })));
  const checkedAt = Date.now();

  const live = results.filter(({ d, r }) => d.live && (r.state === "Operational" || r.state === "Degraded" || r.state === "Down"));
  if (context) {
    try {
      await convex.mutation(api.systemHealth.AdminRecordHealthChecks, {
        token,
        checks: live.map(({ d, r }) => ({
          service: d.id,
          status: r.state as "Operational" | "Degraded" | "Down",
          responseMs: r.responseMs ?? undefined,
          error: r.error ?? undefined,
        })),
      });
    } catch (e) {
      console.error("System health: recording results failed:", e instanceof Error ? e.message : e);
    }
  }

  const history = new Map((context?.history ?? []).map((h) => [h.service, h]));
  const services: ServiceHealth[] = results.map(({ d, r }) => {
    const h = history.get(d.id);
    const recorded = live.some((x) => x.d.id === d.id) && !!context;
    // Include the check that just ran in the 30-day figures.
    const passedNow = r.state === "Operational" ? 1 : 0;
    return {
      id: d.id,
      name: d.name,
      description: d.description,
      state: r.state,
      responseMs: r.responseMs,
      detail: r.detail,
      error: r.error,
      checks30d: recorded ? { total: (h?.total ?? 0) + 1, passed: (h?.passed ?? 0) + passedNow } : null,
      lastFailure: r.state === "Down" || r.state === "Degraded" ? { at: checkedAt, status: r.state, error: r.error } : h?.lastFailure ?? null,
      recorded,
    };
  });

  return {
    checkedAt,
    services,
    jobSync: context?.jobSync ?? null,
    matching: context?.matching ?? null,
    recentFailures: context?.recentFailures ?? [],
  };
}

export async function getSystemHealth(token: string, { refresh = false } = {}) {
  const now = Date.now();
  if (cache) {
    const age = now - cache.checkedAt;
    if ((!refresh && age < CACHE_MS) || (refresh && age < REFRESH_MIN_MS)) {
      // Re-check permission even when serving cached results.
      await getConvexClient().query(api.systemHealth.AdminGetHealthContext, { token, services: [] });
      return { ...cache, cached: true, nextRefreshAt: cache.checkedAt + REFRESH_MIN_MS };
    }
  }
  cache = await runChecks(token);
  return { ...cache, cached: false, nextRefreshAt: cache.checkedAt + REFRESH_MIN_MS };
}

export type SystemHealthData = Awaited<ReturnType<typeof getSystemHealth>>;
