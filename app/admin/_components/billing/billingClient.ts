"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";

// Shared client types/hooks for Subscription Management and Enterprise
// Contracts & Billing (M8). Every action is authorised again on the server.

export { FOCUS, postJson } from "../roles/rbacClient";

export type BillingAccess = {
  canViewSubscriptions: boolean;
  canManageSubscriptions: boolean;
  canViewBilling: boolean;
  canViewContracts: boolean;
  canCreateContracts: boolean;
  canUpdateContracts: boolean;
  canManageContracts: boolean;
  canViewPlans: boolean;
};

export type SubscriptionStatus = "Active" | "Trial" | "Past Due" | "Canceling" | "Pending" | "Expired" | "Cancelled";
export type SubscriptionTab = "Active" | "Pending" | "Expired" | "Cancelled";
export const SUBSCRIPTION_TABS: SubscriptionTab[] = ["Active", "Pending", "Expired", "Cancelled"];

export type SubscriptionRow = {
  id: string;
  kind: "clerk" | "contract";
  subscriber: string;
  email: string | null;
  subscriberType: "Individual" | "Organization";
  organizations: string[];
  plan: string;
  planKey: string | null;
  isDefaultPlan: boolean;
  status: SubscriptionStatus;
  tab: SubscriptionTab;
  billingCycle: string;
  amount: string | null;
  startDate: number | null;
  renewalDate: number | null;
  expiresAt: number | null;
  paymentStatus: string;
  providerId: string | null;
  contractId: string | null;
};

export type SubscriptionOverview = {
  access: BillingAccess;
  rows: SubscriptionRow[];
  coverage: {
    scannedUsers: number;
    totalUsers: number | null;
    failed: number;
    complete: boolean;
    snapshotAt: number;
    clerkSubscriptions: number;
    contracts: number | null;
  };
  metrics: {
    total: number;
    active: number;
    trial: number;
    pending: number;
    pastDue: number;
    expired: number;
    cancelled: number;
    suspended: number | null;
    upcomingRenewals: number;
    mrr: string | null;
    arr: string | null;
    mrrUnavailableReason: string | null;
    distribution: { plan: string; count: number }[];
  };
};

export type Contract = {
  _id: string;
  contractNumber: string;
  organizationId: string;
  organizationName: string;
  organizationStatus: string | null;
  name: string;
  description: string | null;
  status: "Pending" | "Active" | "Expired" | "Terminated";
  planKey: string | null;
  planName: string | null;
  termStart: number;
  termEnd: number;
  seatCommitment: number | null;
  seatCapacity: number | null;
  seatsAssigned: number;
  contractValueMinor: number | null;
  currency: string | null;
  valuePeriod: string | null;
  valueHidden: boolean;
  billingFrequency: string | null;
  paymentTerms: string | null;
  autoRenew: boolean;
  renewalNoticeDays: number | null;
  renewalNotes: string | null;
  renewalCount: number;
  accountOwner: string | null;
  customerContactName: string | null;
  customerContactEmail: string | null;
  notes: string | null;
  activatedAt: number | null;
  endedAt: number | null;
  endReason: string | null;
  termEnded: boolean;
  renewalDueSoon: boolean;
  createdBy: string;
  createdAt: number;
  updatedBy: string | null;
  updatedAt: number;
};

export type ContractsResponse = {
  contracts: Contract[];
  organizations: { _id: string; name: string; status: string; seatCapacity: number | null; contactName: string; contactEmail: string }[];
  planOptions: { planKey: string; name: string; source: "custom" | "clerk"; status: string }[];
  access: BillingAccess;
  clerkError: string | null;
};

export const BILLING_FREQUENCIES = ["Monthly", "Quarterly", "Semi-annual", "Annual", "One-time", "Custom"];
export const VALUE_PERIODS = ["Annual", "Total contract"];

export const STATUS_TONE: Record<string, "success" | "warning" | "destructive" | "neutral"> = {
  Active: "success",
  Trial: "neutral",
  "Past Due": "warning",
  Canceling: "warning",
  Pending: "warning",
  Expired: "neutral",
  Cancelled: "destructive",
  Terminated: "destructive",
};

export function formatValue(c: Pick<Contract, "contractValueMinor" | "currency" | "valuePeriod" | "valueHidden">) {
  if (c.valueHidden) return "Restricted";
  if (c.contractValueMinor === null) return "Not recorded";
  const v = new Intl.NumberFormat("en-US", { style: "currency", currency: c.currency || "USD" }).format(c.contractValueMinor / 100);
  return c.valuePeriod === "Total contract" ? `${v} total` : `${v}/year`;
}

// YYYY-MM-DD in UTC (contract dates are stored as UTC midnight).
export function isoDay(ts: number | null | undefined) {
  return ts ? new Date(ts).toISOString().slice(0, 10) : "";
}

export function useJson<T>(url: string, fallbackError: string) {
  const router = useRouter();
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(
    async (query = "") => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(`${url}${query}`, { cache: "no-store" });
        const json = await res.json().catch(() => ({}));
        if (res.status === 401) {
          router.replace("/admin/login");
          return;
        }
        if (!res.ok) throw new Error(json?.error || fallbackError);
        setData(json as T);
      } catch (e) {
        setError(e instanceof Error ? e.message : fallbackError);
      } finally {
        setLoading(false);
      }
    },
    [url, fallbackError, router]
  );

  useEffect(() => {
    void reload();
  }, [reload]);

  return { data, loading, error, reload };
}
