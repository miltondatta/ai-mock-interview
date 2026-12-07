import { redirect } from "next/navigation";
import { api } from "@/convex/_generated/api";
import { getAdminSession, getConvexClient } from "@/lib/adminAuth";
import SecuritySettings from "../../../_components/settings/SecuritySettings";
import SettingsSection from "../../../_components/settings/SettingsSection";
import { ConfigLoadError } from "../../../_components/settings/ui";
import { loadSection } from "../../../_components/settings/load";
import { getSettingsSection } from "../../../_components/settings/sections";

export const dynamic = "force-dynamic";

export default async function AdminSecuritySettingsPage() {
  const session = await getAdminSession();
  if (!session) redirect("/admin/login");
  const section = getSettingsSection("security");
  const loaded = await loadSection(() => getConvexClient().query(api.adminSettings.AdminGetSecuritySettings, { token: session.token }));
  if (!loaded.ok) {
    return (
      <SettingsSection title={section.name} description={section.description} showSaveBar={false}>
        <ConfigLoadError message={loaded.message} />
      </SettingsSection>
    );
  }
  return <SecuritySettings settings={loaded.data.settings} activeSessions={loaded.data.activeSessions} />;
}
