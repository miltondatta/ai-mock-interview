import { redirect } from "next/navigation";
import { api } from "@/convex/_generated/api";
import { getAdminSession, getConvexClient } from "@/lib/adminAuth";
import EmailNotifications from "../../../_components/settings/EmailNotifications";
import SettingsSection from "../../../_components/settings/SettingsSection";
import { ConfigLoadError } from "../../../_components/settings/ui";
import { loadSection } from "../../../_components/settings/load";
import { getSettingsSection } from "../../../_components/settings/sections";

export const dynamic = "force-dynamic";

export default async function AdminEmailNotificationsPage() {
  const session = await getAdminSession();
  if (!session) redirect("/admin/login");
  const loaded = await loadSection(() => getConvexClient().query(api.adminSettings.AdminCanViewSettings, { token: session.token }));
  if (!loaded.ok) {
    const section = getSettingsSection("email-notifications");
    return (
      <SettingsSection title={section.name} description={section.description} showSaveBar={false}>
        <ConfigLoadError message={loaded.message} />
      </SettingsSection>
    );
  }
  return <EmailNotifications />;
}
