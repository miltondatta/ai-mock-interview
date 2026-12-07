import { ConvexError, v } from "convex/values";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { requireSession } from "./admin";
import { requirePermission } from "./adminRbac";
import { auditValue, recordAudit, type AuditChange } from "./auditLog";
import {
  DEFAULT_LANGUAGE_CODE,
  GENERAL_DEFAULTS,
  GENERAL_SETTING_KEYS,
  PROFILE_IMAGE_MAX_BYTES,
  SECURITY_KEYS,
  isBuiltInInterviewMode,
  readSecuritySettings,
  toInterviewModeValue,
  validateAdminProfile,
  validateGeneralSettings,
  validateInterviewMode,
  validateSecuritySettings,
  type GeneralSettings,
  type SecuritySettings,
} from "./settingsCatalog";

// Settings & My Profile (M10).
//
// All configuration lives in the stores that already existed:
// AdminSettingsTable (general + security key/values), InterviewModeTable,
// AdminLanguageTable and AdminTable (the single administrator account). Every
// settings read requires settings.view and every change settings.update (M6
// permissions, platform scope); My Profile functions act only on the
// signed-in administrator account and need a live session. Every change is
// written to the audit log.

function fail(code: string, message: string, fieldErrors?: Record<string, string>): never {
  throw new ConvexError({ code, message, fieldErrors });
}

function failValidation(fieldErrors: Record<string, string>): never {
  const count = Object.keys(fieldErrors).length;
  fail("VALIDATION", `${count} field${count === 1 ? " needs" : "s need"} attention.`, fieldErrors);
}

async function storedSettings(ctx: QueryCtx | MutationCtx) {
  const rows = await ctx.db.query("AdminSettingsTable").collect();
  return { rows, values: Object.fromEntries(rows.map((r) => [r.key, r.value])) as Record<string, unknown> };
}

function readGeneral(values: Record<string, unknown>): GeneralSettings {
  const str = (v: unknown, d: string) => (typeof v === "string" ? v : d);
  const bool = (v: unknown, d: boolean) => (typeof v === "boolean" ? v : d);
  return {
    siteName: str(values.siteName, GENERAL_DEFAULTS.siteName),
    supportEmail: str(values.supportEmail, GENERAL_DEFAULTS.supportEmail),
    announcement: str(values.announcement, GENERAL_DEFAULTS.announcement),
    allowNewRegistrations: bool(values.allowNewRegistrations, GENERAL_DEFAULTS.allowNewRegistrations),
    maintenanceMode: bool(values.maintenanceMode, GENERAL_DEFAULTS.maintenanceMode),
  };
}

// Upserts key/value rows and returns the audit changes for values that differ.
async function writeSettings(
  ctx: MutationCtx,
  rows: Doc<"AdminSettingsTable">[],
  entries: { key: string; label: string; value: unknown }[]
) {
  const changes: AuditChange[] = [];
  for (const { key, label, value } of entries) {
    const row = rows.find((r) => r.key === key);
    const before = auditValue(row?.value);
    const after = auditValue(value);
    if (row && before === after) continue;
    if (before !== after) changes.push({ field: label, from: before ?? null, to: after ?? null });
    if (row) await ctx.db.patch(row._id, { value });
    else await ctx.db.insert("AdminSettingsTable", { key, value });
  }
  return changes;
}

/* ---------------------------------- General --------------------------------- */

// Permission gate for the read-only settings sections whose data comes from
// the environment or providers (AI, Study Room, Email, Integrations, Subscriptions).
export const AdminCanViewSettings = query({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    await requirePermission(ctx, args.token, "settings.view");
    return true;
  },
});

export const AdminGetGeneralSettings = query({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    await requirePermission(ctx, args.token, "settings.view");
    const { values } = await storedSettings(ctx);
    return readGeneral(values);
  },
});

const GENERAL_LABELS: Record<(typeof GENERAL_SETTING_KEYS)[number], string> = {
  siteName: "Application name",
  supportEmail: "Support email",
  announcement: "Announcement",
  allowNewRegistrations: "Allow new registrations",
  maintenanceMode: "Maintenance mode",
};

export const AdminSaveGeneralSettings = mutation({
  args: {
    token: v.string(),
    siteName: v.string(),
    supportEmail: v.string(),
    announcement: v.string(),
    allowNewRegistrations: v.boolean(),
    maintenanceMode: v.boolean(),
  },
  handler: async (ctx, args) => {
    await requirePermission(ctx, args.token, "settings.update");
    const next: GeneralSettings = {
      siteName: args.siteName.trim(),
      supportEmail: args.supportEmail.trim(),
      announcement: args.announcement.trim(),
      allowNewRegistrations: args.allowNewRegistrations,
      maintenanceMode: args.maintenanceMode,
    };
    const errors = validateGeneralSettings(next);
    if (Object.keys(errors).length > 0) failValidation(errors);

    const { rows } = await storedSettings(ctx);
    const changes = await writeSettings(
      ctx,
      rows,
      GENERAL_SETTING_KEYS.map((key) => ({ key, label: GENERAL_LABELS[key], value: next[key] }))
    );
    if (changes.length > 0) {
      await recordAudit(ctx, {
        module: "System Configuration",
        action: "General settings updated",
        summary: `Changed ${changes.map((c) => c.field).join(", ")}.`,
        targetType: "settings",
        targetLabel: "General Settings",
        changes,
      });
    }
    return { settings: next, changed: changes.map((c) => c.field) };
  },
});

/* --------------------------------- Security --------------------------------- */

const SECURITY_LABELS: Record<keyof SecuritySettings, string> = {
  passwordMinLength: "Admin password minimum length",
  requireUppercase: "Require uppercase letter",
  requireNumber: "Require number",
  requireSymbol: "Require special character",
  sessionHours: "Admin session length (hours)",
  maxSessions: "Max concurrent admin sessions",
};

export const AdminGetSecuritySettings = query({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    await requirePermission(ctx, args.token, "settings.view");
    const { values } = await storedSettings(ctx);
    const now = Date.now();
    const sessions = await ctx.db.query("AdminSessionTable").collect();
    return {
      settings: readSecuritySettings(values),
      activeSessions: sessions.filter((s) => s.expiresAt >= now).length,
    };
  },
});

export const AdminSaveSecuritySettings = mutation({
  args: {
    token: v.string(),
    passwordMinLength: v.number(),
    requireUppercase: v.boolean(),
    requireNumber: v.boolean(),
    requireSymbol: v.boolean(),
    sessionHours: v.number(),
    maxSessions: v.union(v.number(), v.null()),
  },
  handler: async (ctx, args) => {
    await requirePermission(ctx, args.token, "settings.update");
    const { token: _token, ...next } = args;
    const errors = validateSecuritySettings(next);
    if (Object.keys(errors).length > 0) failValidation(errors);

    const { rows } = await storedSettings(ctx);
    const changes = await writeSettings(
      ctx,
      rows,
      (Object.keys(SECURITY_KEYS) as (keyof SecuritySettings)[]).map((k) => ({
        key: SECURITY_KEYS[k],
        label: SECURITY_LABELS[k],
        value: k === "maxSessions" ? next.maxSessions ?? null : next[k],
      }))
    );
    if (changes.length > 0) {
      await recordAudit(ctx, {
        module: "System Configuration",
        action: "Security settings updated",
        summary: `Changed ${changes.map((c) => c.field).join(", ")}.`,
        targetType: "settings",
        targetLabel: "Security Settings",
        changes,
      });
    }
    return { settings: next as SecuritySettings, changed: changes.map((c) => c.field) };
  },
});

// The administrator password rules in force. Needs only a live session: the
// signed-in administrator must be able to change their own password.
export const GetAdminPasswordPolicy = query({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    await requireSession(ctx, args.token);
    const { values } = await storedSettings(ctx);
    return readSecuritySettings(values);
  },
});

/* ------------------------------ Interview modes ------------------------------ */

export const AdminListInterviewModes = query({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    await requirePermission(ctx, args.token, "settings.view");
    const rows = await ctx.db.query("InterviewModeTable").collect();
    return rows
      .sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt - b.createdAt)
      .map((m) => ({
        id: m._id,
        value: m.value,
        label: m.label,
        description: m.description ?? "",
        active: m.active !== false,
        builtIn: isBuiltInInterviewMode(m.value),
      }));
  },
});

export const AdminCreateInterviewMode = mutation({
  args: { token: v.string(), label: v.string(), description: v.string(), active: v.boolean() },
  handler: async (ctx, args) => {
    await requirePermission(ctx, args.token, "settings.update");
    const errors = validateInterviewMode(args.label, args.description);
    if (Object.keys(errors).length > 0) failValidation(errors);
    const label = args.label.trim();
    const value = toInterviewModeValue(label);
    const modes = await ctx.db.query("InterviewModeTable").collect();
    if (modes.some((m) => m.value === value)) {
      fail("CONFLICT", "An interview mode with this name already exists.", { label: "An interview mode with this name already exists." });
    }
    const sortOrder = modes.reduce((max, m) => Math.max(max, m.sortOrder), -1) + 1;
    const id = await ctx.db.insert("InterviewModeTable", {
      value,
      label,
      sortOrder,
      createdAt: Date.now(),
      description: args.description.trim() || undefined,
      active: args.active,
    });
    await recordAudit(ctx, {
      module: "System Configuration",
      action: "Interview mode added",
      summary: `Added interview mode ${label} (${value})${args.active ? "" : " as inactive"}.`,
      targetType: "interview_mode",
      targetId: value,
      targetLabel: `Interview mode: ${label}`,
    });
    return { id, value };
  },
});

export const AdminUpdateInterviewMode = mutation({
  args: {
    token: v.string(),
    id: v.id("InterviewModeTable"),
    label: v.string(),
    description: v.string(),
    active: v.boolean(),
  },
  handler: async (ctx, args) => {
    await requirePermission(ctx, args.token, "settings.update");
    const mode = await ctx.db.get(args.id);
    if (!mode) fail("NOT_FOUND", "This interview mode no longer exists.");
    const errors = validateInterviewMode(args.label, args.description);
    if (Object.keys(errors).length > 0) failValidation(errors);
    const label = args.label.trim();
    const description = args.description.trim();
    const changes: AuditChange[] = [];
    if (mode.label !== label) changes.push({ field: "Name", from: mode.label, to: label });
    if ((mode.description ?? "") !== description) changes.push({ field: "Description", from: mode.description || null, to: description || null });
    const wasActive = mode.active !== false;
    if (wasActive !== args.active) changes.push({ field: "Active", from: wasActive ? "Yes" : "No", to: args.active ? "Yes" : "No" });
    if (changes.length === 0) return { changed: [] as string[] };
    // The stored value (identifier) never changes, so existing interviews,
    // user defaults and labels keep resolving.
    await ctx.db.patch(mode._id, { label, description: description || undefined, active: args.active });
    await recordAudit(ctx, {
      module: "System Configuration",
      action: changes.length === 1 && changes[0].field === "Active" ? (args.active ? "Interview mode activated" : "Interview mode deactivated") : "Interview mode updated",
      summary: `Updated interview mode ${label} (${mode.value}).`,
      targetType: "interview_mode",
      targetId: mode.value,
      targetLabel: `Interview mode: ${label}`,
      changes,
    });
    return { changed: changes.map((c) => c.field) };
  },
});

// Deletes a custom interview mode that nothing references. Built-in modes and
// modes used by an interview or a candidate's saved default can only be
// deactivated.
export const AdminDeleteInterviewMode = mutation({
  args: { token: v.string(), id: v.id("InterviewModeTable") },
  handler: async (ctx, args) => {
    await requirePermission(ctx, args.token, "settings.update");
    const mode = await ctx.db.get(args.id);
    if (!mode) fail("NOT_FOUND", "This interview mode no longer exists.");
    if (isBuiltInInterviewMode(mode.value)) {
      fail("CONFLICT", "Built-in interview modes can't be deleted. Deactivate it instead.");
    }
    const usedByInterview = await ctx.db
      .query("InterviewSessionTable")
      .filter((q) => q.eq(q.field("mode"), mode.value))
      .first();
    const usedAsDefault = await ctx.db
      .query("UserSettingsTable")
      .filter((q) => q.eq(q.field("defaultInterviewMode"), mode.value))
      .first();
    if (usedByInterview || usedAsDefault) {
      fail(
        "CONFLICT",
        `${mode.label} is used by ${usedByInterview ? "existing interviews" : "a candidate's saved interview preferences"} and can't be deleted. Deactivate it instead.`
      );
    }
    await ctx.db.delete(mode._id);
    await recordAudit(ctx, {
      module: "System Configuration",
      action: "Interview mode removed",
      summary: `Removed interview mode ${mode.label} (${mode.value}).`,
      targetType: "interview_mode",
      targetId: mode.value,
      targetLabel: `Interview mode: ${mode.label}`,
    });
    return { ok: true };
  },
});

/* --------------------------------- Languages -------------------------------- */

export const AdminListLanguageSettings = query({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    await requirePermission(ctx, args.token, "settings.view");
    const rows = await ctx.db.query("AdminLanguageTable").collect();
    return rows
      .sort((a, b) => a.createdAt - b.createdAt)
      .map((l) => ({
        id: l._id,
        code: l.code,
        label: l.label,
        flag: l.flag,
        greeting: l.greeting ?? "",
        roleFallback: l.roleFallback ?? "",
        active: l.active !== false,
      }));
  },
});

export const AdminSetLanguageActive = mutation({
  args: { token: v.string(), id: v.id("AdminLanguageTable"), active: v.boolean() },
  handler: async (ctx, args) => {
    await requirePermission(ctx, args.token, "settings.update");
    const language = await ctx.db.get(args.id);
    if (!language) fail("NOT_FOUND", "This language no longer exists.");
    if (!args.active && language.code === DEFAULT_LANGUAGE_CODE) {
      fail("CONFLICT", "English is the default language and can't be deactivated.");
    }
    if ((language.active !== false) === args.active) return { changed: false };
    await ctx.db.patch(language._id, { active: args.active });
    await recordAudit(ctx, {
      module: "System Configuration",
      action: args.active ? "Language activated" : "Language deactivated",
      summary: `${args.active ? "Activated" : "Deactivated"} interview language ${language.label} (${language.code}).`,
      targetType: "language",
      targetId: language.code,
      targetLabel: `Language: ${language.label}`,
      changes: [{ field: "Active", from: args.active ? "No" : "Yes", to: args.active ? "Yes" : "No" }],
    });
    return { changed: true };
  },
});

/* ---------------------------------- Storage --------------------------------- */

const STORAGE_SCAN_CAP = 20000;

// Storage figures the application itself records: resume library files
// (ImageKit, with sizes), practice-coach narration (ImageKit, no sizes) and
// files in Convex storage (organization logos, profile images - with sizes).
export const AdminGetStorageStats = query({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    await requirePermission(ctx, args.token, "settings.view");

    const resumes = await ctx.db.query("ResumeTable").take(STORAGE_SCAN_CAP + 1);
    const resumeRows = resumes.slice(0, STORAGE_SCAN_CAP);
    let resumeBytes = 0;
    let resumesWithoutSize = 0;
    for (const r of resumeRows) {
      if (typeof r.fileSize === "number") resumeBytes += r.fileSize;
      else resumesWithoutSize += 1;
    }

    const coach = await ctx.db.query("PracticeCoachTable").take(STORAGE_SCAN_CAP + 1);
    const audioFiles = coach.slice(0, STORAGE_SCAN_CAP).filter((c) => !!c.audioUrl).length;

    const files = await ctx.db.system.query("_storage").take(STORAGE_SCAN_CAP + 1);
    const fileRows = files.slice(0, STORAGE_SCAN_CAP);
    const convexBytes = fileRows.reduce((sum, f) => sum + (f.size ?? 0), 0);

    return {
      resumes: { count: resumeRows.length, bytes: resumeBytes, withoutSize: resumesWithoutSize, truncated: resumes.length > STORAGE_SCAN_CAP },
      practiceCoachAudio: { count: audioFiles, truncated: coach.length > STORAGE_SCAN_CAP },
      convexFiles: { count: fileRows.length, bytes: convexBytes, truncated: files.length > STORAGE_SCAN_CAP },
    };
  },
});

/* --------------------------------- My Profile -------------------------------- */

async function getAdminRow(ctx: QueryCtx | MutationCtx) {
  const rows = await ctx.db.query("AdminTable").collect();
  return rows[0] ?? null;
}

export const AdminGetMyProfile = query({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    await requireSession(ctx, args.token);
    const admin = await getAdminRow(ctx);
    if (!admin) fail("NOT_FOUND", "The administrator account was not found.");
    const now = Date.now();
    const sessions = (await ctx.db.query("AdminSessionTable").collect())
      .filter((s) => s.expiresAt >= now)
      .sort((a, b) => b.createdAt - a.createdAt)
      // Tokens never leave the server: sessions are identified by row id.
      .map((s) => ({ id: s._id, createdAt: s.createdAt, expiresAt: s.expiresAt, current: s.token === args.token }));
    return {
      username: admin.username,
      displayName: admin.displayName ?? "",
      contactEmail: admin.contactEmail ?? "",
      imageUrl: admin.imageStorageId ? await ctx.storage.getUrl(admin.imageStorageId) : null,
      hasImage: !!admin.imageStorageId,
      passwordChangedAt: admin.passwordChangedAt ?? null,
      mustChangePassword: admin.mustChangePassword,
      sessions,
    };
  },
});

export const AdminGenerateProfileImageUploadUrl = mutation({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    await requireSession(ctx, args.token);
    return await ctx.storage.generateUploadUrl();
  },
});

export const AdminUpdateMyProfile = mutation({
  args: {
    token: v.string(),
    displayName: v.string(),
    contactEmail: v.string(),
    // undefined = keep the current image, null = remove it, id = new upload.
    imageStorageId: v.optional(v.union(v.id("_storage"), v.null())),
  },
  handler: async (ctx, args) => {
    await requireSession(ctx, args.token);
    const admin = await getAdminRow(ctx);
    if (!admin) fail("NOT_FOUND", "The administrator account was not found.");
    const errors = validateAdminProfile(args.displayName, args.contactEmail);
    if (Object.keys(errors).length > 0) failValidation(errors);

    if (args.imageStorageId) {
      const meta = await ctx.db.system.get(args.imageStorageId);
      const type = meta?.contentType ?? "";
      if (!meta || !/^image\/(png|jpe?g|webp|gif)$/i.test(type) || meta.size > PROFILE_IMAGE_MAX_BYTES) {
        if (meta) await ctx.storage.delete(args.imageStorageId);
        failValidation({ image: "Profile image must be a PNG, JPG, WEBP or GIF image up to 2 MB." });
      }
    }

    const displayName = args.displayName.trim();
    const contactEmail = args.contactEmail.trim();
    const changes: AuditChange[] = [];
    if ((admin.displayName ?? "") !== displayName) changes.push({ field: "Display name", from: admin.displayName || null, to: displayName || null });
    if ((admin.contactEmail ?? "") !== contactEmail) changes.push({ field: "Contact email", from: admin.contactEmail || null, to: contactEmail || null });

    const patch: Partial<Doc<"AdminTable">> = { displayName: displayName || undefined, contactEmail: contactEmail || undefined };
    let replacedImage: Id<"_storage"> | null = null;
    if (args.imageStorageId !== undefined && args.imageStorageId !== (admin.imageStorageId ?? null)) {
      patch.imageStorageId = args.imageStorageId ?? undefined;
      replacedImage = admin.imageStorageId ?? null;
      changes.push({ field: "Profile image", from: admin.imageStorageId ? "Set" : null, to: args.imageStorageId ? "Updated" : "Removed" });
    }
    if (changes.length === 0) return { changed: [] as string[] };

    await ctx.db.patch(admin._id, patch);
    // The previous image is no longer referenced by anything.
    if (replacedImage) await ctx.storage.delete(replacedImage);
    await recordAudit(ctx, {
      module: "Administrator Account",
      action: "Profile updated",
      summary: `Updated ${changes.map((c) => c.field.toLowerCase()).join(", ")}.`,
      targetType: "admin_account",
      targetLabel: admin.username,
      changes,
    });
    return { changed: changes.map((c) => c.field) };
  },
});

// Ends another administrator session (the current one signs out normally).
export const AdminRevokeSession = mutation({
  args: { token: v.string(), sessionId: v.id("AdminSessionTable") },
  handler: async (ctx, args) => {
    const current = await requireSession(ctx, args.token);
    if (current._id === args.sessionId) fail("CONFLICT", "Use Log out to end the session you're using.");
    const target = await ctx.db.get(args.sessionId);
    if (!target) return { ok: true };
    await ctx.db.delete(target._id);
    const admin = await getAdminRow(ctx);
    await recordAudit(ctx, {
      module: "Administrator Account",
      action: "Session revoked",
      summary: `Signed out an administrator session started ${new Date(target.createdAt).toISOString()}.`,
      targetType: "admin_account",
      targetLabel: admin?.username ?? "admin",
    });
    return { ok: true };
  },
});
