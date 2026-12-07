import Link from "next/link";
import { redirect } from "next/navigation";
import { api } from "@/convex/_generated/api";
import { getAdminSession, getConvexClient } from "@/lib/adminAuth";
import { envStatus } from "@/lib/adminSettings";
import { CODE_LANGUAGE_OPTIONS, WORKSPACE_TOOLS } from "@/app/(routes)/study-room/session/[sessionId]/workspaceTypes";
import SettingsSection from "../../../_components/settings/SettingsSection";
import { Card, ConfigLoadError, Notice, ReadOnlyRow, SourceBadge } from "../../../_components/settings/ui";
import { loadSection } from "../../../_components/settings/load";
import { getSettingsSection } from "../../../_components/settings/sections";

export const dynamic = "force-dynamic";

const TOOL_DETAILS: Record<string, string> = {
  whiteboard: "Shared drawing canvas; the tutor can draw with learner approval.",
  code: "Monaco editor with sandboxed code execution (Piston).",
  notes: "Session notes, saved automatically.",
};

// Study Room Configuration (M10, approved design young-road-5828). The Study
// Room has no runtime configuration store: tools, code languages and the tutor
// are defined in application code and on the ElevenLabs agent. Shown
// read-only from those real sources; no new tools, no change to tool
// invocation or panel behaviour.
export default async function AdminStudyRoomSettingsPage() {
  const session = await getAdminSession();
  if (!session) redirect("/admin/login");
  const section = getSettingsSection("study-room");
  const loaded = await loadSection(() => getConvexClient().query(api.adminSettings.AdminCanViewSettings, { token: session.token }));

  const [agentId] = envStatus("ELEVENLABS_STUDY_ROOM_AGENT_ID");
  const [piston] = envStatus("PISTON_API_URL");
  const studyModel = process.env.GEMINI_STUDY_ROOM_MODEL?.trim() || "gemini-2.5-flash (default)";
  const overrideEnabled = process.env.NEXT_PUBLIC_ELEVENLABS_LANGUAGE_OVERRIDE_ENABLED === "true";

  return (
    <SettingsSection title={section.name} description={section.description} showSaveBar={false}>
      {!loaded.ok ? (
        <ConfigLoadError message={loaded.message} />
      ) : (
        <>
          <Notice>
            The AI Study Room has no runtime settings: its tools and tutor are defined in application code and on the ElevenLabs agent, so
            this section is read-only. Plan access is configured in the Feature Entitlement Matrix.
          </Notice>

          <Card title="Study Room Availability">
            <div className="flex flex-col divide-y divide-border">
              <ReadOnlyRow label="AI Study Room" value="Available to all signed-in candidates" source="Application code" />
              <ReadOnlyRow
                label="Eligible Plans"
                value={<Link href="/admin/subscription/entitlements" className="font-medium text-primary hover:underline">Feature Entitlement Matrix</Link>}
                source="Entitlements: study_room, study_room.tools"
                description="These entitlements can be configured per plan but are not enforced by the Study Room yet."
              />
            </div>
          </Card>

          <Card title="Tutor Configuration">
            <div className="flex flex-col divide-y divide-border">
              <ReadOnlyRow
                label="AI Tutor (voice)"
                value={<SourceBadge tone={agentId.set ? "success" : "warning"}>{agentId.name}: {agentId.set ? "Set" : "Not set"}</SourceBadge>}
                source="ElevenLabs agent"
                description="Tutor persona, voice and system prompt are configured on the ElevenLabs agent."
              />
              <ReadOnlyRow label="Session summaries" value={<span className="font-mono text-xs">{studyModel}</span>} source="Google Gemini (GEMINI_STUDY_ROOM_MODEL)" />
              <ReadOnlyRow label="Tutor language override" value={overrideEnabled ? "Enabled" : "Disabled"} source="NEXT_PUBLIC_ELEVENLABS_LANGUAGE_OVERRIDE_ENABLED" />
            </div>
          </Card>

          <Card title="Feature Availability — Study Room Tools">
            <div className="flex flex-col divide-y divide-border">
              {WORKSPACE_TOOLS.map((t) => (
                <div key={t.id} className="py-3">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-medium text-foreground">{t.label}</p>
                      <p className="text-xs text-muted-foreground">{TOOL_DETAILS[t.id]}</p>
                    </div>
                    <SourceBadge tone="success">Available</SourceBadge>
                  </div>
                  {t.id === "code" && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {CODE_LANGUAGE_OPTIONS.map((l) => (
                        <span key={l.value} className="rounded-full border border-border bg-muted/30 px-2.5 py-1 text-[11px] font-medium text-foreground/80">
                          {l.label}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ))}
              <ReadOnlyRow
                label="Code execution service"
                value={piston.set ? "Custom Piston URL" : "Public Piston instance"}
                source="PISTON_API_URL"
              />
              <ReadOnlyRow label="Screen Share" value="Not available" source="Not implemented" />
            </div>
          </Card>
        </>
      )}
    </SettingsSection>
  );
}
