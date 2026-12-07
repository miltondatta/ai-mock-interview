import SettingsNav from "../../_components/settings/SettingsNav";

// Centralized Settings section (M10): settings navigation on the left, the
// active section on the right (approved SettingsSectionLayout).
export default function AdminSettingsLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-5 sm:flex-row">
      <SettingsNav />
      <div className="flex min-w-0 flex-1 flex-col">{children}</div>
    </div>
  );
}
