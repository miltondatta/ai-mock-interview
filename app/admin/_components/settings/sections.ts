import {
  SlidersHorizontal,
  ShieldCheck,
  ListChecks,
  Sparkles,
  Target,
  Languages,
  BookOpen,
  Mail,
  Plug,
  CreditCard,
  HardDrive,
} from "lucide-react";
import type { ElementType } from "react";

// Settings sections (M10 - approved SettingsNav design, letters A-K). Single
// source for the settings navigation, page titles and breadcrumbs.

export type SettingsSectionDef = {
  id: string;
  name: string; // nav label + page title + breadcrumb
  description: string;
  path: string;
  icon: ElementType;
};

export const SETTINGS_SECTIONS: SettingsSectionDef[] = [
  { id: "general", name: "General Settings", description: "Application identity, regional defaults and global configuration.", path: "/admin/settings/general", icon: SlidersHorizontal },
  { id: "security", name: "Security Settings", description: "Administrator password policy and session rules, plus where candidate authentication is managed.", path: "/admin/settings/security", icon: ShieldCheck },
  { id: "interview-modes", name: "Interview Modes", description: "Manage and configure available interview modes, carried over from the existing configuration.", path: "/admin/settings/interview-modes", icon: ListChecks },
  { id: "ai-configuration", name: "AI Configuration", description: "Which AI provider and model powers each feature, and where it is configured.", path: "/admin/settings/ai-configuration", icon: Sparkles },
  { id: "job-matching", name: "Job Matching Configuration", description: "Preserved from the existing configuration — parameters, thresholds, preferences and change history.", path: "/admin/settings/job-matching", icon: Target },
  { id: "language-management", name: "Language Management", description: "Supported languages, the platform default, and per-language settings.", path: "/admin/settings/language", icon: Languages },
  { id: "study-room", name: "Study Room Configuration", description: "AI Study Room availability, tutor and the collaborative tools offered.", path: "/admin/settings/study-room", icon: BookOpen },
  { id: "email-notifications", name: "Email & Notifications", description: "Transactional emails and which account, subscription and system notifications are sent.", path: "/admin/settings/email-notifications", icon: Mail },
  { id: "integrations", name: "Integrations", description: "Status and configuration for connected services. Credentials are never displayed here.", path: "/admin/settings/integrations", icon: Plug },
  { id: "subscription-settings", name: "Subscription Settings", description: "Billing currency, renewal behaviour and platform-wide subscription policies.", path: "/admin/settings/subscription-settings", icon: CreditCard },
  { id: "storage-management", name: "Storage Management", description: "Storage usage, upload limits, file policies and allowed file types.", path: "/admin/settings/storage", icon: HardDrive },
];

export function getSettingsSection(id: string) {
  return SETTINGS_SECTIONS.find((s) => s.id === id)!;
}

export function findSettingsSectionByPath(pathname: string | null) {
  if (!pathname) return null;
  return SETTINGS_SECTIONS.find((s) => pathname === s.path || pathname.startsWith(s.path + "/")) ?? null;
}
