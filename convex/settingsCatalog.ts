// Settings catalogue (M10) - pure TypeScript, shared by Convex functions, the
// Next.js API routes and the admin UI (no Convex server imports, no
// non-function exports are registered as Convex functions).
//
// Every value here is stored in the existing AdminSettingsTable key/value
// store - there is no second settings store.

/* ---------------------------- General settings ---------------------------- */

// The keys General Settings has always stored (admin.GetSettings/SaveSettings).
export const GENERAL_SETTING_KEYS = [
  "siteName",
  "supportEmail",
  "announcement",
  "allowNewRegistrations",
  "maintenanceMode",
] as const;
export type GeneralSettingKey = (typeof GENERAL_SETTING_KEYS)[number];

export type GeneralSettings = {
  siteName: string;
  supportEmail: string;
  announcement: string;
  allowNewRegistrations: boolean;
  maintenanceMode: boolean;
};

// Same defaults as admin.ts DEFAULT_SETTINGS (shown until a value is saved).
export const GENERAL_DEFAULTS: GeneralSettings = {
  siteName: "AI Mock Interview",
  supportEmail: "",
  announcement: "",
  allowNewRegistrations: true,
  maintenanceMode: false,
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateGeneralSettings(s: GeneralSettings): Record<string, string> {
  const errors: Record<string, string> = {};
  const name = s.siteName.trim();
  if (!name) errors.siteName = "Application name is required.";
  else if (name.length > 80) errors.siteName = "Application name must be 80 characters or fewer.";
  const email = s.supportEmail.trim();
  if (email && (email.length > 254 || !EMAIL_RE.test(email))) errors.supportEmail = "Enter a valid email address.";
  if (s.announcement.trim().length > 300) errors.announcement = "Announcement must be 300 characters or fewer.";
  return errors;
}

/* ---------------------------- Security settings --------------------------- */
// Enforced for the administrator panel login only (convex/admin.ts
// CreateSession, app/api/admin/change-password). Candidate authentication
// policies are owned by Clerk and are not configurable here. Every option can
// only keep or tighten the behaviour that existed before M10 (8 h sessions,
// 8-character passwords, unlimited concurrent sessions).

export const SECURITY_KEYS = {
  passwordMinLength: "security.adminPasswordMinLength",
  requireUppercase: "security.adminPasswordRequireUppercase",
  requireNumber: "security.adminPasswordRequireNumber",
  requireSymbol: "security.adminPasswordRequireSymbol",
  sessionHours: "security.adminSessionHours",
  maxSessions: "security.adminMaxSessions",
} as const;

export type SecuritySettings = {
  passwordMinLength: number;
  requireUppercase: boolean;
  requireNumber: boolean;
  requireSymbol: boolean;
  sessionHours: number;
  maxSessions: number | null; // null = no limit
};

export const SECURITY_DEFAULTS: SecuritySettings = {
  passwordMinLength: 8,
  requireUppercase: false,
  requireNumber: false,
  requireSymbol: false,
  sessionHours: 8,
  maxSessions: null,
};

export const SESSION_HOUR_OPTIONS = [1, 2, 4, 8] as const;
export const PASSWORD_MIN_LENGTH_FLOOR = 8;
export const PASSWORD_MIN_LENGTH_CEILING = 64;
export const MAX_SESSIONS_CEILING = 10;

export function validateSecuritySettings(s: SecuritySettings): Record<string, string> {
  const errors: Record<string, string> = {};
  if (
    !Number.isInteger(s.passwordMinLength) ||
    s.passwordMinLength < PASSWORD_MIN_LENGTH_FLOOR ||
    s.passwordMinLength > PASSWORD_MIN_LENGTH_CEILING
  ) {
    errors.passwordMinLength = `Must be a whole number between ${PASSWORD_MIN_LENGTH_FLOOR} and ${PASSWORD_MIN_LENGTH_CEILING}.`;
  }
  if (!(SESSION_HOUR_OPTIONS as readonly number[]).includes(s.sessionHours)) {
    errors.sessionHours = "Choose one of the listed session lengths.";
  }
  if (s.maxSessions !== null && (!Number.isInteger(s.maxSessions) || s.maxSessions < 1 || s.maxSessions > MAX_SESSIONS_CEILING)) {
    errors.maxSessions = `Must be a whole number between 1 and ${MAX_SESSIONS_CEILING}, or empty for no limit.`;
  }
  return errors;
}

// Reads the security settings out of AdminSettingsTable rows (key -> value),
// falling back to the defaults for anything missing or out of range.
export function readSecuritySettings(stored: Record<string, unknown>): SecuritySettings {
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
  const bool = (v: unknown) => (typeof v === "boolean" ? v : undefined);
  const s: SecuritySettings = {
    passwordMinLength: num(stored[SECURITY_KEYS.passwordMinLength]) ?? SECURITY_DEFAULTS.passwordMinLength,
    requireUppercase: bool(stored[SECURITY_KEYS.requireUppercase]) ?? SECURITY_DEFAULTS.requireUppercase,
    requireNumber: bool(stored[SECURITY_KEYS.requireNumber]) ?? SECURITY_DEFAULTS.requireNumber,
    requireSymbol: bool(stored[SECURITY_KEYS.requireSymbol]) ?? SECURITY_DEFAULTS.requireSymbol,
    sessionHours: num(stored[SECURITY_KEYS.sessionHours]) ?? SECURITY_DEFAULTS.sessionHours,
    maxSessions: num(stored[SECURITY_KEYS.maxSessions]) ?? SECURITY_DEFAULTS.maxSessions,
  };
  // Never let a corrupted value weaken the login below the pre-M10 behaviour.
  if (s.passwordMinLength < PASSWORD_MIN_LENGTH_FLOOR) s.passwordMinLength = PASSWORD_MIN_LENGTH_FLOOR;
  if (!(SESSION_HOUR_OPTIONS as readonly number[]).includes(s.sessionHours)) s.sessionHours = SECURITY_DEFAULTS.sessionHours;
  if (s.maxSessions !== null && (s.maxSessions < 1 || s.maxSessions > MAX_SESSIONS_CEILING)) s.maxSessions = null;
  return s;
}

export type PasswordRule = { id: string; label: string; met: boolean };

// The administrator password rules in force, evaluated against a candidate
// password. Used by the Change Password screen (live checklist) and enforced
// again by the change-password API route.
export function passwordRules(policy: SecuritySettings, password: string): PasswordRule[] {
  const rules: PasswordRule[] = [
    { id: "length", label: `At least ${policy.passwordMinLength} characters`, met: password.length >= policy.passwordMinLength },
  ];
  if (policy.requireUppercase) rules.push({ id: "upper", label: "At least one uppercase letter", met: /[A-Z]/.test(password) });
  if (policy.requireNumber) rules.push({ id: "number", label: "At least one number", met: /[0-9]/.test(password) });
  if (policy.requireSymbol) rules.push({ id: "symbol", label: "At least one special character", met: /[^A-Za-z0-9]/.test(password) });
  return rules;
}

export const PASSWORD_MAX_LENGTH = 128;

/* ----------------------------- Interview modes ---------------------------- */

// The interview modes the application shipped with (admin.ts
// DEFAULT_INTERVIEW_MODES and the candidate fallback list in
// app/(routes)/_components/InterviewOptions.tsx). They can be renamed and
// deactivated but not deleted.
export const BUILT_IN_INTERVIEW_MODE_VALUES = [
  "hr",
  "technical",
  "behavioral",
  "managerial",
  "system-design",
  "coding",
  "case-study",
  "project-management",
  "graduate-fresher",
  "executive",
  "stress",
  "rapid-fire",
] as const;

export function isBuiltInInterviewMode(value: string) {
  return (BUILT_IN_INTERVIEW_MODE_VALUES as readonly string[]).includes(value);
}

// "Sales Interview (B2B)" -> "sales-interview-b2b", matching the existing mode values.
export function toInterviewModeValue(label: string) {
  return label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function validateInterviewMode(label: string, description: string): Record<string, string> {
  const errors: Record<string, string> = {};
  const name = label.trim();
  if (!name) errors.label = "Mode name is required.";
  else if (name.length > 80) errors.label = "Mode name must be 80 characters or fewer.";
  else if (!toInterviewModeValue(name)) errors.label = "Mode name must contain letters or numbers.";
  if (description.trim().length > 300) errors.description = "Description must be 300 characters or fewer.";
  return errors;
}

/* -------------------------------- Languages ------------------------------- */

// English is the fallback/default language in application code
// (app/(routes)/settings/languages.ts DEFAULT_* constants, utils/elevenlabsContext.ts).
export const DEFAULT_LANGUAGE_CODE = "en";

/* --------------------------------- Profile -------------------------------- */

export const PROFILE_IMAGE_MAX_BYTES = 2 * 1024 * 1024;

export function validateAdminProfile(displayName: string, contactEmail: string): Record<string, string> {
  const errors: Record<string, string> = {};
  if (displayName.trim().length > 80) errors.displayName = "Display name must be 80 characters or fewer.";
  const email = contactEmail.trim();
  if (email && (email.length > 254 || !EMAIL_RE.test(email))) errors.contactEmail = "Enter a valid email address.";
  return errors;
}
