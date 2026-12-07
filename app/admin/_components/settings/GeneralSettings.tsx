"use client";

import { validateGeneralSettings, type GeneralSettings as GeneralValues } from "@/convex/settingsCatalog";
import SettingsSection, { useSettingsForm } from "./SettingsSection";
import { Card, Field, Notice, ReadOnlyRow, SourceBadge, ToggleRow, fieldClass, postJson } from "./ui";
import { getSettingsSection } from "./sections";

// General Settings (M10, approved design sweetly-meadow-2019). Editable values
// are the AdminSettingsTable keys General Settings always stored. Branding,
// regional defaults and the default plan are shown read-only from their real
// source - they have no runtime setting in the application.
export default function GeneralSettings({
  settings,
  defaultPlan,
  billingError,
}: {
  settings: GeneralValues;
  defaultPlan: string | null;
  billingError: string | null;
}) {
  const section = getSettingsSection("general");
  const form = useSettingsForm<GeneralValues>({
    initial: settings,
    validate: validateGeneralSettings,
    submit: (v) => postJson("/api/admin/settings", "POST", v),
    sectionName: "General settings",
    confirm: {
      title: "Save general settings?",
      description: "These values are stored platform-wide immediately and recorded in the audit log.",
    },
  });
  const { values, set, fieldErrors: e } = form;
  const storedOnly = <SourceBadge tone="warning">Stored — not yet read by the candidate app</SourceBadge>;

  return (
    <SettingsSection
      title={section.name}
      description={section.description}
      dirty={form.dirty}
      saving={form.saving}
      onSave={form.requestSave}
      onCancel={form.cancel}
      banner={form.banner}
    >
      <Card title="Application Identity & Branding">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Application Name" required error={e.siteName} hint={storedOnly}>
            <input value={values.siteName} onChange={(ev) => set("siteName", ev.target.value)} maxLength={80} className={fieldClass(e.siteName)} />
          </Field>
          <Field label="Primary Brand Color" hint={<SourceBadge>Theme in app/globals.css</SourceBadge>}>
            <div className="flex items-center gap-2">
              <span className="size-10 shrink-0 rounded-lg border border-border bg-primary" aria-hidden="true" />
              <input value="Theme primary colour (--primary)" disabled className={fieldClass()} />
            </div>
          </Field>
          <div className="flex flex-col gap-1.5 text-sm font-medium text-foreground sm:col-span-2">
            Application Logo
            <div className="flex items-center gap-3 rounded-xl border border-dashed border-border bg-muted/20 p-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/vivaloop-logo.png" alt="VivaLoops logo" className="h-12 w-auto max-w-[160px] rounded-lg object-contain" />
              <div className="flex-1 text-xs text-muted-foreground">
                Current logo: <span className="font-mono">public/vivaloop-logo.png</span>. The logo is a bundled asset; changing it needs a deployment.
              </div>
              <SourceBadge>Application asset</SourceBadge>
            </div>
          </div>
        </div>
      </Card>

      <Card title="Regional & Default Preferences">
        <div className="flex flex-col divide-y divide-border">
          <ReadOnlyRow label="Timezone" value="Viewer's local timezone" source="Browser" description="Admin dates and times are shown in each viewer's local timezone; no platform timezone setting exists." />
          <ReadOnlyRow label="Date Format" value="Viewer's locale format" source="Browser" />
          <ReadOnlyRow
            label="Default Plan for New Signups"
            value={defaultPlan ?? (billingError ? "Unavailable" : "No default plan")}
            source="Clerk Billing (default plan)"
            description={billingError ?? "The plan Clerk Billing assigns by default. Change it in the Clerk Dashboard."}
          />
          <ReadOnlyRow label="Default Interview Level" value="Basic" source="Application code" description="Used on Create Interview until a candidate saves their own Interview Preferences." />
        </div>
      </Card>

      <Card title="General Application Configuration">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Support Email" error={e.supportEmail} hint="Shown to administrators as the support contact (e.g. when logging tickets).">
            <input type="email" value={values.supportEmail} onChange={(ev) => set("supportEmail", ev.target.value)} className={fieldClass(e.supportEmail)} placeholder="support@example.com" />
          </Field>
          <Field label="Announcement Banner" error={e.announcement} hint={storedOnly}>
            <input value={values.announcement} onChange={(ev) => set("announcement", ev.target.value)} maxLength={300} className={fieldClass(e.announcement)} placeholder="Leave blank for none" />
          </Field>
        </div>
        <div className="mt-2 flex flex-col divide-y divide-border">
          <ToggleRow
            title="Allow Public Signups"
            description="New candidates can create accounts without an invitation."
            checked={values.allowNewRegistrations}
            onChange={() => set("allowNewRegistrations", !values.allowNewRegistrations)}
            note={storedOnly}
          />
          <ToggleRow
            title="Maintenance Mode"
            description="Temporarily block candidate access while showing a maintenance notice."
            checked={values.maintenanceMode}
            onChange={() => set("maintenanceMode", !values.maintenanceMode)}
            tone="destructive"
            note={storedOnly}
          />
        </div>
        <div className="mt-3">
          <Notice tone="warning">
            Sign-up and maintenance flags are saved but not enforced: candidate sign-up is handled by Clerk and no code in the candidate
            application reads these values yet. Turning them on does not block anyone.
          </Notice>
        </div>
      </Card>
      {form.overlays}
    </SettingsSection>
  );
}
