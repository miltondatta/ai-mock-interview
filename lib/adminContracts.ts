import { api } from "@/convex/_generated/api";
import { getConvexClient } from "@/lib/adminAuth";
import { readString } from "@/lib/adminRbac";
import { listClerkPlans } from "@/lib/adminPlans";

// Request helpers for the Enterprise Contracts API (M8).

// "YYYY-MM-DD" (or a timestamp) -> UTC midnight timestamp; null when absent/invalid.
export function readDate(body: Record<string, unknown> | null, key: string) {
  const v = body?.[key];
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const t = Date.parse(`${v}T00:00:00Z`);
  return Number.isFinite(t) ? t : null;
}

function readNumber(body: Record<string, unknown> | null, key: string) {
  const v = body?.[key];
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(String(v).replace(/,/g, ""));
  return Number.isFinite(n) ? n : NaN; // NaN fails validation with a clear message
}

export function readContractInput(body: Record<string, unknown> | null) {
  return {
    organizationId: readString(body, "organizationId", 100),
    name: readString(body, "name", 200),
    description: readString(body, "description", 1000) || undefined,
    planKey: readString(body, "planKey", 120) || undefined,
    termStart: readDate(body, "termStart") ?? NaN,
    termEnd: readDate(body, "termEnd") ?? NaN,
    seatCommitment: readNumber(body, "seatCommitment"),
    contractValue: readNumber(body, "contractValue"),
    currency: readString(body, "currency", 3) || undefined,
    valuePeriod: readString(body, "valuePeriod", 30) || undefined,
    billingFrequency: readString(body, "billingFrequency", 30) || undefined,
    paymentTerms: readString(body, "paymentTerms", 80) || undefined,
    autoRenew: body?.autoRenew === true,
    renewalNoticeDays: readNumber(body, "renewalNoticeDays"),
    accountOwner: readString(body, "accountOwner", 120) || undefined,
    customerContactName: readString(body, "customerContactName", 120) || undefined,
    customerContactEmail: readString(body, "customerContactEmail", 200) || undefined,
    notes: readString(body, "notes", 2000) || undefined,
  };
}

// A contract's plan must be an M7 custom plan or a current Clerk plan.
export async function validatePlanKey(token: string, planKey: string | undefined) {
  if (!planKey) return null;
  const configs = await getConvexClient()
    .query(api.subscriptionPlans.AdminListPlanConfigs, { token })
    .catch(() => null);
  if (configs?.some((c) => c.planKey === planKey && c.source === "custom")) return null;
  try {
    if ((await listClerkPlans()).some((p) => p.slug === planKey)) return null;
  } catch {
    return "Clerk Billing plans couldn't be checked. Please try again.";
  }
  return "Select a plan from the list.";
}
