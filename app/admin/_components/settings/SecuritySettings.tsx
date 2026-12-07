"use client";

import Link from "next/link";
import {
  MAX_SESSIONS_CEILING,
  PASSWORD_MIN_LENGTH_CEILING,
  PASSWORD_MIN_LENGTH_FLOOR,
  SESSION_HOUR_OPTIONS,
  validateSecuritySettings,
  type SecuritySettings as SecurityValues,
} from "@/convex/settingsCatalog";
import SettingsSection, { useSettingsForm } from "./SettingsSection";
import { Card, Field, Notice, ReadOnlyRow, SourceBadge, ToggleRow, fieldClass, postJson } from "./ui";
import { getSettingsSection } from "./sections";

// Form values keep numeric inputs as strings while editing.
type FormValues = {
  passwordMinLength: string;
  requireUppercase: boolean;
  requireNumber: boolean;
  requireSymbol: boolean;
  sessionHours: string;
  maxSessions: string; // "" = no limit
};

const toForm = (s: SecurityValues): FormValues => ({
  passwordMinLength: String(s.passwordMinLength),
  requireUppercase: s.requireUppercase,
  requireNumber: s.requireNumber,
  requireSymbol: s.requireSymbol,
  sessionHours: String(s.sessionHours),
  maxSessions: s.maxSessions === null ? "" : String(s.maxSessions),
});

const toValues = (f: FormValues): SecurityValues => ({
  passwordMinLength: f.passwordMinLength.trim() === "" ? NaN : Number(f.passwordMinLength),
  requireUppercase: f.requireUppercase,
  requireNumber: f.requireNumber,
  requireSymbol: f.requireSymbol,
  sessionHours: Number(f.sessionHours),
  maxSessions: f.maxSessions.trim() === "" ? null : Number(f.maxSessions),
});

// Security Settings (M10, approved design safely-summer-1989). Only controls
// the backend actually enforces are editable - all for the administrator
// panel login. Candidate authentication is Clerk's and is shown as such.
export default function SecuritySettings({ settings, activeSessions }: { settings: SecurityValues; activeSessions: number }) {
  const section = getSettingsSection("security");
  const form = useSettingsForm<FormValues>({
    initial: toForm(settings),
    validate: (f) => validateSecuritySettings(toValues(f)),
    submit: (f) => postJson("/api/admin/settings/security", "POST", toValues(f)),
    sectionName: "Security settings",
    confirm: {
      title: "Save security settings?",
      description:
        "Password rules apply to the next administrator password change. Session rules apply to new administrator sign-ins; current sessions keep their original expiry.",
    },
  });
  const { values, set, fieldErrors: e } = form;
  const enforced = <SourceBadge tone="success">Enforced for the admin panel login</SourceBadge>;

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
      <Card title="Password Policy" description="Applies to the administrator account password. Enforced by the server when the password is changed.">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Minimum Length" error={e.passwordMinLength} hint={`${PASSWORD_MIN_LENGTH_FLOOR}–${PASSWORD_MIN_LENGTH_CEILING} characters.`}>
            <input
              type="number"
              min={PASSWORD_MIN_LENGTH_FLOOR}
              max={PASSWORD_MIN_LENGTH_CEILING}
              value={values.passwordMinLength}
              onChange={(ev) => set("passwordMinLength", ev.target.value)}
              className={fieldClass(e.passwordMinLength)}
            />
          </Field>
          <Field label="Password Expiry" hint={<SourceBadge>Not supported</SourceBadge>}>
            <input value="Never (password expiry isn't implemented)" disabled className={fieldClass()} />
          </Field>
        </div>
        <div className="mt-4 flex flex-col divide-y divide-border">
          <ToggleRow title="Require uppercase letter" checked={values.requireUppercase} onChange={() => set("requireUppercase", !values.requireUppercase)} />
          <ToggleRow title="Require number" checked={values.requireNumber} onChange={() => set("requireNumber", !values.requireNumber)} />
          <ToggleRow title="Require special symbol" checked={values.requireSymbol} onChange={() => set("requireSymbol", !values.requireSymbol)} />
        </div>
        <div className="mt-2">{enforced}</div>
      </Card>

      <Card title="Session Management" description={`${activeSessions} active administrator session${activeSessions === 1 ? "" : "s"} right now.`}>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Admin Session Length" error={e.sessionHours} hint="Sessions end this long after sign-in (absolute, not idle).">
            <select value={values.sessionHours} onChange={(ev) => set("sessionHours", ev.target.value)} className={fieldClass(e.sessionHours)}>
              {SESSION_HOUR_OPTIONS.map((h) => (
                <option key={h} value={String(h)}>
                  {h === 1 ? "1 hour" : `${h} hours`}
                  {h === 8 ? " (default)" : ""}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Max Concurrent Admin Sessions" error={e.maxSessions} hint={`1–${MAX_SESSIONS_CEILING}; leave empty for no limit. The oldest sessions are signed out at the next sign-in.`}>
            <input
              type="number"
              min={1}
              max={MAX_SESSIONS_CEILING}
              value={values.maxSessions}
              placeholder="No limit"
              onChange={(ev) => set("maxSessions", ev.target.value)}
              className={fieldClass(e.maxSessions)}
            />
          </Field>
        </div>
        <div className="mt-3 flex flex-col divide-y divide-border">
          <ReadOnlyRow label="Idle Session Timeout" value="Not supported" source="Not implemented" description="Admin sessions expire only at the end of the session length above." />
          <ReadOnlyRow label="Sign out other sessions" value="Automatic on password change" source="Enforced" description={<>Individual sessions can be ended from <Link href="/admin/profile" className="font-medium text-primary hover:underline">My Profile</Link>.</>} />
        </div>
        <div className="mt-2">{enforced}</div>
      </Card>

      <Card title="Login Restrictions & Access Policies">
        <div className="flex flex-col divide-y divide-border">
          <ReadOnlyRow label="Max Failed Login Attempts / Lockout" value="Not available" source="Not implemented" description="The admin login doesn't record failed attempts, so no lockout policy can be enforced." />
          <ReadOnlyRow label="Enforce Admin IP Allowlist" value="Not available" source="Infrastructure" description="IP addresses aren't collected by the application; restrict access at the hosting or network layer." />
        </div>
      </Card>

      <Card title="Multi-Factor Authentication & Account Security">
        <div className="flex flex-col divide-y divide-border">
          <ReadOnlyRow label="Require MFA for Admin Accounts" value="Not available" source="Not implemented" description="The admin panel login (username + password) has no MFA support." />
          <ReadOnlyRow label="Candidate sign-in, password policy & MFA" value="Managed by Clerk" source="Clerk Dashboard" description="Candidate authentication settings can't be changed from the admin panel." />
        </div>
        <div className="mt-3">
          <Notice>Only settings marked &quot;Enforced&quot; change behaviour. Nothing here weakens the login: the session length can only be 8 hours or shorter and the password minimum can't go below 8 characters.</Notice>
        </div>
      </Card>
      {form.overlays}
    </SettingsSection>
  );
}
