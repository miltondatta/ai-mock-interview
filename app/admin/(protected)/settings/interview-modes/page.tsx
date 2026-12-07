import { redirect } from "next/navigation";
import { api } from "@/convex/_generated/api";
import { getAdminSession, getConvexClient } from "@/lib/adminAuth";
import InterviewModes from "../../../_components/settings/InterviewModes";
import SettingsSection from "../../../_components/settings/SettingsSection";
import { ConfigLoadError } from "../../../_components/settings/ui";
import { loadSection } from "../../../_components/settings/load";
import { getSettingsSection } from "../../../_components/settings/sections";

export const dynamic = "force-dynamic";

export default async function AdminInterviewModesPage() {
  const session = await getAdminSession();
  if (!session) redirect("/admin/login");
  const section = getSettingsSection("interview-modes");

  const loaded = await loadSection(async () => {
    const convex = getConvexClient();
    let modes = await convex.query(api.adminSettings.AdminListInterviewModes, { token: session.token });
    // First visit seeds the interview modes the app shipped with (unchanged behaviour).
    if (modes.length === 0) {
      await convex.mutation(api.admin.SeedDefaultInterviewModes, { token: session.token });
      modes = await convex.query(api.adminSettings.AdminListInterviewModes, { token: session.token });
    }
    return modes;
  });

  if (!loaded.ok) {
    return (
      <SettingsSection title={section.name} description={section.description} showSaveBar={false}>
        <ConfigLoadError message={loaded.message} />
      </SettingsSection>
    );
  }
  return <InterviewModes modes={loaded.data} />;
}
