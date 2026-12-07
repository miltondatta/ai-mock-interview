import { redirect } from "next/navigation";
import { api } from "@/convex/_generated/api";
import { getAdminSession, getConvexClient } from "@/lib/adminAuth";
import JobMatching from "../../../_components/settings/JobMatching";
import SettingsSection from "../../../_components/settings/SettingsSection";
import { ConfigLoadError } from "../../../_components/settings/ui";
import { loadSection } from "../../../_components/settings/load";
import { getSettingsSection } from "../../../_components/settings/sections";

export const dynamic = "force-dynamic";

// Admin > Settings > Job Matching. Same backend as before
// (convex/jobMatchingConfig.ts - validated, audited); only the screen follows
// the approved M10 design. Note from the original implementation: only the
// automatic-sync toggle changes behaviour today; the other values are stored,
// validated and audited for the matching milestones that will read them.
export default async function AdminJobMatchingSettingsPage() {
  const session = await getAdminSession();
  if (!session) redirect("/admin/login");
  const section = getSettingsSection("job-matching");

  const loaded = await loadSection(async () => {
    const convex = getConvexClient();
    const [config, audit] = await Promise.all([
      convex.query(api.jobMatchingConfig.GetJobMatchingConfig, { token: session.token }),
      convex.query(api.jobMatchingConfig.GetJobMatchingConfigAudit, { token: session.token }),
    ]);
    return { config, audit };
  });

  if (!loaded.ok) {
    return (
      <SettingsSection title={section.name} description={section.description} showSaveBar={false}>
        <ConfigLoadError message={loaded.message} />
      </SettingsSection>
    );
  }
  return (
    <JobMatching
      config={loaded.data.config}
      audit={loaded.data.audit.map((a) => ({
        id: a._id,
        changedAt: a.changedAt,
        adminUsername: a.adminUsername,
        settingKey: a.settingKey,
        previousValue: a.previousValue,
        newValue: a.newValue,
      }))}
    />
  );
}
