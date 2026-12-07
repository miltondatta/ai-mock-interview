import Link from "next/link";
import { redirect } from "next/navigation";
import { CircleAlert, CircleCheck, CircleMinus, CircleDashed, TriangleAlert } from "lucide-react";
import { api } from "@/convex/_generated/api";
import { getAdminSession, getConvexClient } from "@/lib/adminAuth";
import { getIntegrations, type IntegrationStatus } from "@/lib/adminSettings";
import SettingsSection from "../../../_components/settings/SettingsSection";
import { ConfigLoadError, Notice, SourceBadge } from "../../../_components/settings/ui";
import { loadSection } from "../../../_components/settings/load";
import { getSettingsSection } from "../../../_components/settings/sections";
import { formatDateTime } from "../../../_lib/format";

export const dynamic = "force-dynamic";

const STATUS_STYLE: Record<IntegrationStatus, { cls: string; Icon: typeof CircleCheck }> = {
  Connected: { cls: "bg-success/10 text-success", Icon: CircleCheck },
  Degraded: { cls: "bg-warning/10 text-warning-foreground", Icon: TriangleAlert },
  Error: { cls: "bg-destructive/10 text-destructive", Icon: CircleAlert },
  "Not configured": { cls: "bg-muted text-muted-foreground", Icon: CircleMinus },
  "Not monitored": { cls: "bg-muted text-muted-foreground", Icon: CircleDashed },
};

// Integrations (M10, approved design zealous-dawn-1188). Connection status
// is the live System Health check (M9); configuration status is only whether
// each environment variable is set - no credential value, masked or not, is
// ever sent to the browser. Connect/Disconnect/Reveal from the design are not
// offered: integrations are configured through deployment environment
// variables and provider dashboards, and no destructive change is possible here.
export default async function AdminIntegrationsPage() {
  const session = await getAdminSession();
  if (!session) redirect("/admin/login");
  const section = getSettingsSection("integrations");
  const loaded = await loadSection(async () => {
    await getConvexClient().query(api.adminSettings.AdminCanViewSettings, { token: session.token });
    return getIntegrations(session.token);
  });

  return (
    <SettingsSection title={section.name} description={section.description} showSaveBar={false}>
      {!loaded.ok ? (
        <ConfigLoadError message={loaded.message} />
      ) : (
        <>
          <Notice>
            For security, API keys and secrets are never displayed in the admin panel — only whether each one is set. Credentials are managed
            in the deployment environment and rotated from each provider&apos;s own dashboard. Connection status comes from the live checks
            in{" "}
            <Link href="/admin/system-health" className="font-medium text-primary hover:underline">
              System Health
            </Link>
            {loaded.data.checkedAt ? ` (checked ${formatDateTime(loaded.data.checkedAt)}${loaded.data.cached ? ", cached" : ""})` : ""}.
          </Notice>
          {loaded.data.healthError && <Notice tone="warning">{loaded.data.healthError}</Notice>}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {loaded.data.integrations.map((i) => {
              const { cls, Icon } = STATUS_STYLE[i.status];
              return (
                <div key={i.id} className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-5 shadow-sm">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-bold text-foreground">{i.name}</p>
                      <p className="text-xs text-muted-foreground">{i.category}</p>
                    </div>
                    <span className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${cls}`}>
                      <Icon className="size-3.5" /> {i.status}
                    </span>
                  </div>
                  <p className="text-xs text-foreground/80">{i.description}</p>
                  <div className="rounded-xl border border-border bg-muted/20 px-3 py-2">
                    {i.credentials.length === 0 ? (
                      <span className="text-xs text-muted-foreground">{i.id === "n8n" ? "Webhook URLs defined in application code" : "No credentials"}</span>
                    ) : (
                      <div className="flex flex-wrap gap-1">
                        {i.credentials.map((c) => (
                          <SourceBadge key={c.name} tone={c.set ? "success" : "warning"}>
                            <span className="font-mono">{c.name}</span>: {c.set ? "Set" : "Not set"}
                          </SourceBadge>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="flex flex-col gap-0.5 pt-1 text-xs text-muted-foreground">
                    <span>{i.statusDetail}</span>
                    <span>
                      Last checked: {i.lastChecked ? formatDateTime(i.lastChecked) : "—"}
                      {i.lastSync ? ` · ${i.lastSync.label}: ${formatDateTime(i.lastSync.at)}` : ""}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </SettingsSection>
  );
}
