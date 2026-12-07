import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { api } from "@/convex/_generated/api";
import { getAdminSession, getConvexClient } from "@/lib/adminAuth";
import { getBillingSummary } from "@/lib/adminSettings";
import SettingsSection from "../../../_components/settings/SettingsSection";
import { Card, ConfigLoadError, Notice, ReadOnlyRow, SourceBadge } from "../../../_components/settings/ui";
import { loadSection } from "../../../_components/settings/load";
import { getSettingsSection } from "../../../_components/settings/sections";

export const dynamic = "force-dynamic";

const MODULES = [
  { href: "/admin/subscription", title: "Plans & Features", desc: "Subscription plan directory and plan configuration (M7)." },
  { href: "/admin/subscription/entitlements", title: "Feature Entitlement Matrix", desc: "Features and limits per plan (M7)." },
  { href: "/admin/billing", title: "Subscription Management", desc: "Customer subscriptions from Clerk Billing (M8)." },
  { href: "/admin/billing/enterprise", title: "Enterprise Contracts & Billing", desc: "Enterprise contracts and terms (M8)." },
];

// Subscription Settings (M10, approved design cleverly-road-2840). Clerk
// Billing is the authoritative billing system: currency, trials, renewals,
// proration, grace periods and payment retries are configured there, and no
// application-level global subscription setting exists. This section shows
// those facts read-only and links to the existing modules instead of adding a
// second plan or billing interface.
export default async function AdminSubscriptionSettingsPage() {
  const session = await getAdminSession();
  if (!session) redirect("/admin/login");
  const section = getSettingsSection("subscription-settings");
  const loaded = await loadSection(async () => {
    await getConvexClient().query(api.adminSettings.AdminCanViewSettings, { token: session.token });
    return getBillingSummary();
  });

  return (
    <SettingsSection title={section.name} description={section.description} showSaveBar={false}>
      {!loaded.ok ? (
        <ConfigLoadError message={loaded.message} />
      ) : (
        <>
          <Notice>
            Billing configuration lives in Clerk Billing (Clerk Dashboard). Values below are read from Clerk and can&apos;t be changed here.
          </Notice>
          {!loaded.data.available && <Notice tone="warning">{loaded.data.reason}</Notice>}

          <Card title="Billing Configuration">
            <div className="flex flex-col divide-y divide-border">
              <ReadOnlyRow label="Billing Provider" value="Clerk Billing" source="Integration" />
              <ReadOnlyRow
                label="Currency"
                value={loaded.data.available ? (loaded.data.currencies.length ? loaded.data.currencies.join(", ") : "No paid plans") : "Unavailable"}
                source="Clerk Billing plans"
              />
              <ReadOnlyRow label="Prices are Tax-Inclusive" value="Managed in Clerk Billing" source="Clerk Dashboard" />
              <ReadOnlyRow label="Invoice Number Prefix" value="Managed in Clerk Billing" source="Clerk Dashboard" description="Enterprise contract numbers use the CTR-YYYY-NNN format (application code)." />
            </div>
          </Card>

          <Card title="Renewal Configuration">
            <div className="flex flex-col divide-y divide-border">
              <ReadOnlyRow label="Auto-Renewal" value="Managed in Clerk Billing" source="Clerk Dashboard" />
              <ReadOnlyRow label="Payment Grace Period" value="Managed in Clerk Billing" source="Clerk Dashboard" />
              <ReadOnlyRow label="Failed Payment Retry Attempts" value="Managed in Clerk Billing" source="Clerk Dashboard" />
            </div>
          </Card>

          <Card title="Subscription Policies">
            <div className="flex flex-col divide-y divide-border">
              <ReadOnlyRow label="Mid-Cycle Downgrades & Proration" value="Managed in Clerk Billing" source="Clerk Dashboard" />
              <ReadOnlyRow
                label="Default Plan for New Signups"
                value={loaded.data.available ? loaded.data.defaultPlan ?? "No default plan" : "Unavailable"}
                source="Clerk Billing"
              />
            </div>
            {loaded.data.available && loaded.data.plans.length > 0 && (
              <div className="mt-3 overflow-x-auto rounded-xl border border-border">
                <table className="w-full min-w-[520px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-border text-xs font-medium text-muted-foreground">
                      <th className="px-4 py-2.5">Plan</th>
                      <th className="px-3 py-2.5">Payer</th>
                      <th className="px-3 py-2.5">Billing</th>
                      <th className="px-3 py-2.5">Free Trial</th>
                      <th className="px-3 py-2.5">Visibility</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {loaded.data.plans.map((p) => (
                      <tr key={`${p.payer}-${p.name}`}>
                        <td className="px-4 py-2.5 font-medium text-foreground">{p.name}</td>
                        <td className="px-3 py-2.5 text-foreground/80">{p.payer}</td>
                        <td className="px-3 py-2.5 text-foreground/80">{p.cycles}</td>
                        <td className="px-3 py-2.5 text-foreground/80">{p.trialDays ? `${p.trialDays} days` : "None"}</td>
                        <td className="px-3 py-2.5">
                          <SourceBadge tone={p.visible ? "success" : "muted"}>{p.visible ? "Public" : "Hidden"}</SourceBadge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card title="Related Modules" description="Plans, entitlements, subscriptions and contracts are managed in their own modules.">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {MODULES.map((m) => (
                <Link key={m.href} href={m.href} className="group flex items-center justify-between gap-3 rounded-xl border border-border px-4 py-3 transition-colors hover:bg-muted">
                  <div>
                    <p className="text-sm font-semibold text-foreground">{m.title}</p>
                    <p className="text-xs text-muted-foreground">{m.desc}</p>
                  </div>
                  <ArrowRight className="size-4 text-muted-foreground group-hover:text-foreground" />
                </Link>
              ))}
            </div>
          </Card>
        </>
      )}
    </SettingsSection>
  );
}
