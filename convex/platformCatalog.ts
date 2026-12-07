// Platform Management catalogue (M9) - pure TypeScript, shared by Convex
// functions and the admin UI (no Convex server imports).

/* -------------------------------- Audit log -------------------------------- */

// Modules (categories) an audit event can belong to. Events come from the
// general AdminAuditLogTable and from the feature logs that already existed.
export const AUDIT_MODULES = [
  "User Management",
  "Organization Management",
  "Seat Allocation",
  "Roles & Permissions",
  "Plans & Entitlements",
  "Subscriptions",
  "Enterprise Contracts",
  "System Configuration",
  "Support",
  "Administrator Account", // M10 - My Profile, password, sessions
] as const;
export type AuditModule = (typeof AUDIT_MODULES)[number];

export const AUDIT_RESULTS = ["Success", "Failure"] as const;
export type AuditResult = (typeof AUDIT_RESULTS)[number];

// Where an event is stored. Event ids are "<source>:<document id>".
export const AUDIT_SOURCES = ["admin", "billing", "jobmatching", "seats", "invitation", "import"] as const;
export type AuditSource = (typeof AUDIT_SOURCES)[number];

/* --------------------------------- Support --------------------------------- */

export const TICKET_STATUSES = ["Open", "In Progress", "Waiting for Customer", "Resolved", "Closed"] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];

export const TICKET_PRIORITIES = ["Low", "Medium", "High", "Critical"] as const;
export type TicketPriority = (typeof TICKET_PRIORITIES)[number];

// Categories map to real VivaLoops areas.
export const TICKET_CATEGORIES = [
  "Account & Sign-in",
  "Billing & Subscription",
  "Interviews",
  "AI Study Room",
  "Study Planner",
  "Question Bank",
  "Job Matching & Resumes",
  "Organization & Seats",
  "Technical Issue",
  "Other",
] as const;

// How the request reached the support team (tickets are logged by admins).
export const TICKET_CHANNELS = ["Email", "Phone", "Chat", "In person", "Other"] as const;

export function isTicketStatus(s: string): s is TicketStatus {
  return (TICKET_STATUSES as readonly string[]).includes(s);
}
export function isTicketPriority(s: string): s is TicketPriority {
  return (TICKET_PRIORITIES as readonly string[]).includes(s);
}
