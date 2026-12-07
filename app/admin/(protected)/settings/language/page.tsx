import { redirect } from "next/navigation";
import { api } from "@/convex/_generated/api";
import { getAdminSession, getConvexClient } from "@/lib/adminAuth";
import { hasBuiltInGreeting } from "@/utils/elevenlabsContext";
import { elevenLabsVoiceTier } from "../../../_lib/elevenlabsLanguages";
import LanguageManagement from "../../../_components/settings/LanguageManagement";
import SettingsSection from "../../../_components/settings/SettingsSection";
import { ConfigLoadError } from "../../../_components/settings/ui";
import { loadSection } from "../../../_components/settings/load";
import { getSettingsSection } from "../../../_components/settings/sections";

export const dynamic = "force-dynamic";

export default async function AdminLanguageSettingsPage() {
  const session = await getAdminSession();
  if (!session) redirect("/admin/login");
  const section = getSettingsSection("language-management");

  const loaded = await loadSection(async () => {
    const convex = getConvexClient();
    let languages = await convex.query(api.adminSettings.AdminListLanguageSettings, { token: session.token });
    // First visit seeds the languages the app shipped with (unchanged behaviour).
    if (languages.length === 0) {
      await convex.mutation(api.admin.SeedDefaultLanguages, { token: session.token });
      languages = await convex.query(api.adminSettings.AdminListLanguageSettings, { token: session.token });
    }
    return languages.map((l) => ({
      ...l,
      builtInGreeting: hasBuiltInGreeting(l.code),
      voiceTier: elevenLabsVoiceTier(l.code),
    }));
  });

  if (!loaded.ok) {
    return (
      <SettingsSection title={section.name} description={section.description} showSaveBar={false}>
        <ConfigLoadError message={loaded.message} />
      </SettingsSection>
    );
  }
  return (
    <LanguageManagement
      languages={loaded.data}
      languageOverrideEnabled={process.env.NEXT_PUBLIC_ELEVENLABS_LANGUAGE_OVERRIDE_ENABLED === "true"}
    />
  );
}
