"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { EntitlementValue } from "@/convex/entitlementCatalog";

// Shared client types/helpers for the Subscription Plans & Entitlements
// screens (M7). Every action is authorised again on the server
// (convex/subscriptionPlans.ts, M6 `plans.*` permissions).

export type AdminPlan = {
  key: string;
  source: "clerk" | "custom";
  clerkPlanId: string | null;
  name: string;
  description: string;
  planType: string;
  targetCustomer: string;
  payerType: "user" | "org" | null;
  status: string;
  isDefault: boolean;
  monthlyPrice: string | null;
  annualPrice: string | null;
  monthlyAmount: number | null;
  billingCycle: string;
  freeTrialDays: number | null;
  clerkFeatures: string[];
  seatLimit: number | null;
  entitlements: EntitlementValue[];
  configured: boolean;
  missingInClerk: boolean;
  updatedAt: number | null;
  updatedBy: string | null;
};

export type PlansResponse = {
  plans: AdminPlan[];
  clerkError: string | null;
  clerkPlanKeys: string[];
  clerkAvailable: boolean;
};

export { FOCUS, postJson } from "../roles/rbacClient";

// Price as shown in the directory (design: "$X/month", "Contact Us").
export function priceLabel(p: AdminPlan) {
  if (p.monthlyPrice === null) return "Contact Us";
  return `${p.monthlyPrice}/month`;
}

// Directory order: Clerk plans by price, then custom plans by name.
export function sortPlans(plans: AdminPlan[]) {
  return [...plans].sort((a, b) => {
    if (a.source !== b.source) return a.source === "clerk" ? -1 : 1;
    if (a.source === "clerk") return (a.monthlyAmount ?? 0) - (b.monthlyAmount ?? 0) || a.name.localeCompare(b.name);
    return a.name.localeCompare(b.name);
  });
}

export function usePlans() {
  const router = useRouter();
  const [data, setData] = useState<PlansResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(
    async (fresh = false) => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(`/api/admin/subscription-plans${fresh ? "?fresh=1" : ""}`, { cache: "no-store" });
        const json = await res.json().catch(() => ({}));
        if (res.status === 401) {
          router.replace("/admin/login");
          return;
        }
        if (!res.ok) throw new Error(json?.error || "Unable to load subscription plans.");
        setData({ ...(json as PlansResponse), plans: sortPlans((json as PlansResponse).plans) });
      } catch (e) {
        setError(e instanceof Error ? e.message : "Unable to load subscription plans.");
      } finally {
        setLoading(false);
      }
    },
    [router]
  );

  useEffect(() => {
    void reload();
  }, [reload]);

  return { data, loading, error, reload };
}
