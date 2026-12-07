import { redirect } from "next/navigation";
import { api } from "@/convex/_generated/api";
import { getAdminSession, getConvexClient } from "@/lib/adminAuth";
import { getAiConfiguration } from "@/lib/adminSettings";
import SettingsSection from "../../../_components/settings/SettingsSection";
import { Card, ConfigLoadError, Notice, ReadOnlyRow, SourceBadge } from "../../../_components/settings/ui";
import { loadSection } from "../../../_components/settings/load";
import { getSettingsSection } from "../../../_components/settings/sections";

export const dynamic = "force-dynamic";

// AI Configuration (M10, approved design gentle-valley-4424). Every model and
// prompt in this application is configured outside a runtime settings store
// (environment variables, n8n workflows, ElevenLabs agents, Tavus persona),
// so this section is read-only and shows where each is configured. No API key
// value is ever read into the page - only whether it is set.
export default async function AdminAiConfigurationPage() {
  const session = await getAdminSession();
  if (!session) redirect("/admin/login");
  const section = getSettingsSection("ai-configuration");
  // Same permission as the other settings sections.
  const loaded = await loadSection(async () => {
    await getConvexClient().query(api.adminSettings.AdminCanViewSettings, { token: session.token });
    return getAiConfiguration();
  });

  return (
    <SettingsSection title={section.name} description={section.description} showSaveBar={false}>
      {!loaded.ok ? (
        <ConfigLoadError message={loaded.message} />
      ) : (
        <>
          <Notice>
            AI models and prompts are deployment-level configuration: Gemini models come from environment variables, and interview
            generation, feedback, Practice Coach and resume match run in n8n workflows whose prompts and models are edited in n8n. Changing
            them requires a redeploy or an edit in the provider, so they are shown read-only. API keys are never displayed.
          </Notice>

          <Card title="AI Model Configuration" description="The provider and model behind each AI feature.">
            <div className="overflow-x-auto rounded-xl border border-border">
              <table className="w-full min-w-[720px] text-left text-sm">
                <thead>
                  <tr className="border-b border-border text-xs font-medium text-muted-foreground">
                    <th className="px-4 py-2.5">Feature</th>
                    <th className="px-3 py-2.5">Provider</th>
                    <th className="px-3 py-2.5">Model</th>
                    <th className="px-3 py-2.5">Credentials</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {loaded.data.map((f) => (
                    <tr key={f.feature}>
                      <td className="px-4 py-2.5 font-medium text-foreground">{f.feature}</td>
                      <td className="px-3 py-2.5 text-foreground/80">{f.provider}</td>
                      <td className="px-3 py-2.5">
                        <p className="font-mono text-xs text-foreground">{f.model}</p>
                        <p className="text-[11px] text-muted-foreground">{f.modelSource}</p>
                      </td>
                      <td className="px-3 py-2.5">
                        {f.credentials.length === 0 ? (
                          <span className="text-xs text-muted-foreground">Webhook URL in application code</span>
                        ) : (
                          <div className="flex flex-wrap gap-1">
                            {f.credentials.map((c) => (
                              <SourceBadge key={c.name} tone={c.set ? "success" : "warning"}>
                                {c.name}: {c.set ? "Set" : "Not set"}
                              </SourceBadge>
                            ))}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <Card title="AI Prompt Configuration" description="Controls Interview Question Generation, Interview Evaluation and Review Generation.">
            <div className="flex flex-col divide-y divide-border">
              <ReadOnlyRow label="Interview Question Generation Prompt" value="Defined in the n8n workflow" source="n8n" />
              <ReadOnlyRow label="Interview Evaluation & Review Prompt" value="Defined in the n8n feedback workflow" source="n8n" />
              <ReadOnlyRow label="Live interviewer behaviour" value="ElevenLabs agent system prompt" source="ElevenLabs Dashboard" description="The localized first message is built in application code (utils/elevenlabsContext.ts)." />
              <ReadOnlyRow label="Question Bank, Study Planner, Study Room & profile import prompts" value="Application code" source="Code" />
            </div>
          </Card>

          <Card title="Usage Configuration">
            <div className="flex flex-col divide-y divide-border">
              <ReadOnlyRow label="Platform Monthly Token Cap" value="Not available" source="Not implemented" description="AI token usage isn't recorded by the application, so no token cap can be enforced. Provider-side quotas apply." />
              <ReadOnlyRow label="Per-User Limits" value="Plan entitlements" source="Plans & Features" description="Feature usage limits per plan are managed in the Feature Entitlement Matrix." />
            </div>
          </Card>
        </>
      )}
    </SettingsSection>
  );
}
