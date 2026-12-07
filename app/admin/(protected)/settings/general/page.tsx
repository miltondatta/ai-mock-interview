import { redirect } from "next/navigation";
import { api } from "@/convex/_generated/api";
import { getAdminSession, getConvexClient } from "@/lib/adminAuth";
import { getBillingSummary } from "@/lib/adminSettings";
import GeneralSettings from "../../../_components/settings/GeneralSettings";
import SettingsSection from "../../../_components/settings/SettingsSection";
import { ConfigLoadError } from "../../../_components/settings/ui";
import { loadSection } from "../../../_components/settings/load";
import { getSettingsSection } from "../../../_components/settings/sections";

export const dynamic = "force-dynamic";

export default async function AdminGeneralSettingsPage() {
  const session = await getAdminSession();
  if (!session) redirect("/admin/login");
  const section = getSettingsSection("general");

  const loaded = await loadSection(async () => {
    const [settings, billing] = await Promise.all([
      getConvexClient().query(api.adminSettings.AdminGetGeneralSettings, { token: session.token }),
      getBillingSummary(),
    ]);
    return { settings, defaultPlan: billing.available ? billing.defaultPlan : null, billingError: billing.available ? null : billing.reason };
  });

  if (!loaded.ok) {
    return (
      <SettingsSection title={section.name} description={section.description} showSaveBar={false}>
        <ConfigLoadError message={loaded.message} />
      </SettingsSection>
    );
  }
  return <GeneralSettings {...loaded.data} />;
}
