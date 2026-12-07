// Roles & Permissions catalog (M6).
//
// Pure TypeScript (no Convex server imports) so it can be used by Convex
// functions *and* the admin UI. This file is the single source of truth for:
//   - permission identifiers (stable strings "<category>.<action>"; never
//     rename one - roles store these strings),
//   - the module / category grouping shown in the Permission Matrix,
//   - which permissions are platform-only (can never be granted by an
//     organization-scoped role),
//   - the protected system roles.
//
// Only functionality that really exists in the VivaLoops admin panel is
// listed. Interview Management, Study Planner, AI Study Room, Question Bank,
// Usage & Analytics, Audit Logs and Support have no administrative functions
// today, so they have no permissions yet (add them here when they do).

export type PermissionAction = "view" | "create" | "update" | "delete" | "import" | "export" | "assign" | "manage";

export const PERMISSION_ACTIONS: { id: PermissionAction; label: string }[] = [
  { id: "view", label: "View" },
  { id: "create", label: "Create" },
  { id: "update", label: "Update" },
  { id: "delete", label: "Delete" },
  { id: "import", label: "Import" },
  { id: "export", label: "Export" },
  { id: "assign", label: "Assign" },
  { id: "manage", label: "Manage" },
];

export type PermissionDef = {
  id: string; // "<category>.<action>"
  action: PermissionAction;
  description: string;
  platformOnly: boolean;
};

export type PermissionCategory = {
  id: string;
  name: string;
  description: string;
  permissions: PermissionDef[];
};

export type PermissionModule = {
  id: string;
  label: string;
  categories: PermissionCategory[];
};

type ActionSpec = [PermissionAction, string, ("platform" | "org")?];

function category(id: string, name: string, description: string, defaultScope: "platform" | "org", actions: ActionSpec[]): PermissionCategory {
  return {
    id,
    name,
    description,
    permissions: actions.map(([action, desc, scope]) => ({
      id: `${id}.${action}`,
      action,
      description: desc,
      platformOnly: (scope ?? defaultScope) === "platform",
    })),
  };
}

export const PERMISSION_MODULES: PermissionModule[] = [
  {
    id: "overview",
    label: "Platform Overview",
    categories: [
      category("dashboard", "Dashboard", "Platform-wide admin dashboard.", "platform", [
        ["view", "View platform KPIs, charts and system health."],
      ]),
    ],
  },
  {
    id: "people",
    label: "People & Organizations",
    categories: [
      category("users", "Users", "VivaLoops user accounts (User Management).", "platform", [
        ["view", "View the user directory and user details."],
        ["create", "Create user accounts."],
        ["update", "Edit user name and phone."],
        ["import", "Bulk import users from CSV/XLSX."],
        ["export", "Export the user list."],
        ["manage", "Suspend and activate user accounts."],
      ]),
      category("invitations", "Invitations", "Email invitations to join VivaLoops.", "platform", [
        ["view", "View invitations and their status."],
        ["create", "Send invitations."],
        ["manage", "Resend and revoke invitations."],
      ]),
      category("organizations", "Organizations", "Tenant organizations.", "platform", [
        ["view", "View the organization directory and details."],
        ["create", "Create organizations."],
        ["update", "Edit organization profiles and logos."],
        ["manage", "Suspend, activate, archive and restore organizations."],
      ]),
      category("organization_members", "Organization Members", "Membership of users in an organization.", "org", [
        ["view", "View an organization's members."],
        ["assign", "Add users to an organization."],
        ["update", "Change a member's department or team."],
        ["delete", "Remove members from an organization."],
      ]),
      category("departments", "Departments & Teams", "Organization structure.", "org", [
        ["view", "View departments and teams."],
        ["create", "Create departments and teams."],
        ["update", "Rename departments/teams and set managers or leads."],
        ["delete", "Delete departments and teams."],
      ]),
      category("seats", "Seat Allocation", "Enterprise seats of an organization.", "org", [
        ["view", "View seat usage and history."],
        ["assign", "Assign, reassign, release and reserve seats."],
        ["manage", "Set an organization's seat capacity.", "platform"],
      ]),
      category("roles", "Roles & Permissions", "Roles, permissions and role assignments.", "platform", [
        ["view", "View roles, permissions and assignments.", "org"],
        ["create", "Create custom roles."],
        ["update", "Edit custom roles and their permissions."],
        ["delete", "Delete unassigned custom roles."],
        ["assign", "Assign and remove roles for users.", "org"],
        ["manage", "Activate and deactivate custom roles."],
      ]),
    ],
  },
  {
    id: "subscriptions",
    label: "Subscriptions & Revenue",
    categories: [
      category("plans", "Plans & Features", "Subscription plan configuration and feature entitlements (M7).", "platform", [
        ["view", "View plans, entitlements and subscriber counts."],
        ["create", "Create custom (Enterprise) plans."],
        ["update", "Edit plan configuration and feature entitlements."],
        ["delete", "Delete custom plans."],
        ["manage", "Activate and deactivate custom plans."],
      ]),
      category("subscriptions", "Subscriptions", "Customer subscriptions held in Clerk Billing (M8).", "platform", [
        ["view", "View subscriptions, their status and history."],
        ["manage", "Cancel subscriptions through Clerk Billing."],
      ]),
      category("contracts", "Enterprise Contracts", "Commercial agreements with enterprise organizations (M8).", "platform", [
        ["view", "View enterprise contracts.", "org"],
        ["create", "Create enterprise contracts."],
        ["update", "Edit contract details."],
        ["manage", "Activate, renew, expire and terminate contracts."],
      ]),
      category("billing", "Billing & Revenue", "Financial figures: amounts, contract values and recurring revenue (M8).", "platform", [
        ["view", "View subscription amounts, contract values, MRR and ARR."],
      ]),
    ],
  },
  {
    id: "jobs",
    label: "Jobs & Matching",
    categories: [
      category("jobs", "Jobs", "Job listings managed by administrators.", "platform", [
        ["view", "View job listings."],
        ["create", "Create job listings."],
        ["update", "Edit job listings."],
        ["delete", "Delete job listings."],
      ]),
      category("job_matching", "Job Matching", "Job matching configuration.", "platform", [
        ["view", "View the job matching configuration and its audit trail."],
        ["update", "Change the job matching configuration."],
      ]),
    ],
  },
  {
    id: "configuration",
    label: "Configuration",
    categories: [
      category("settings", "Settings", "General settings, languages and interview modes.", "platform", [
        ["view", "View platform settings."],
        ["update", "Change settings, languages and interview modes."],
      ]),
    ],
  },
];

export const PERMISSION_CATEGORIES: PermissionCategory[] = PERMISSION_MODULES.flatMap((m) => m.categories);
export const ALL_PERMISSIONS: PermissionDef[] = PERMISSION_CATEGORIES.flatMap((c) => c.permissions);
export const ALL_PERMISSION_IDS: string[] = ALL_PERMISSIONS.map((p) => p.id);

const PERMISSION_INDEX = new Map(ALL_PERMISSIONS.map((p) => [p.id, p]));

export function getPermission(id: string): PermissionDef | undefined {
  return PERMISSION_INDEX.get(id);
}

export function isKnownPermission(id: string) {
  return PERMISSION_INDEX.has(id);
}

export function isPlatformOnlyPermission(id: string) {
  return PERMISSION_INDEX.get(id)?.platformOnly ?? true;
}

// Permissions an organization-scoped role may contain.
export const ORGANIZATION_PERMISSION_IDS: string[] = ALL_PERMISSIONS.filter((p) => !p.platformOnly).map((p) => p.id);

// Sorted, de-duplicated, known permissions only (unknown ids are dropped so a
// renamed/removed permission can never grant anything).
export function normalizePermissionList(ids: readonly string[]): string[] {
  return Array.from(new Set(ids.filter(isKnownPermission))).sort();
}

/* ------------------------------ System roles ------------------------------ */

export type RoleScope = "platform" | "organization";

export type SystemRoleDef = {
  key: string; // stable id, stored in RoleAssignmentTable.roleKey
  name: string;
  description: string;
  scope: RoleScope;
  permissions: string[];
  // Can be assigned to VivaLoops users from Role Assignment.
  assignable: boolean;
  // Shown instead of an assignment count.
  holderNote?: string;
};

export const SUPER_ADMIN_ROLE_KEY = "system:super_admin";
export const CANDIDATE_ROLE_KEY = "system:candidate";
export const ORGANIZATION_ADMIN_ROLE_KEY = "system:organization_admin";

export const SYSTEM_ROLES: SystemRoleDef[] = [
  {
    key: SUPER_ADMIN_ROLE_KEY,
    name: "Super Admin",
    description: "Unrestricted access to every admin panel capability. Held by the admin panel administrator account.",
    scope: "platform",
    permissions: [...ALL_PERMISSION_IDS].sort(),
    // Not assignable from the form: the admin panel administrator account is
    // the only holder, so it can never be removed (no lockout possible).
    assignable: false,
    holderNote: "Admin panel administrator account",
  },
  {
    key: ORGANIZATION_ADMIN_ROLE_KEY,
    name: "Organization Admin",
    description: "Manage members, departments & teams, seats and role assignments within one organization.",
    scope: "organization",
    permissions: [...ORGANIZATION_PERMISSION_IDS].sort(),
    assignable: true,
  },
  {
    key: CANDIDATE_ROLE_KEY,
    name: "Candidate",
    description: "Default role of every VivaLoops user: practice interviews and personal tools. No admin permissions.",
    scope: "platform",
    permissions: [],
    // Implicit for every user; nothing to assign.
    assignable: false,
    holderNote: "Every VivaLoops user (implicit)",
  },
];

export const RESERVED_ROLE_NAMES = new Set(SYSTEM_ROLES.map((r) => r.name.toLowerCase()));

export function getSystemRole(key: string): SystemRoleDef | undefined {
  return SYSTEM_ROLES.find((r) => r.key === key);
}

export function isSystemRoleKey(key: string) {
  return key.startsWith("system:");
}

// Counts granted permissions by category (for summaries).
export function summarizePermissions(ids: readonly string[]) {
  const set = new Set(ids);
  let categories = 0;
  for (const c of PERMISSION_CATEGORIES) if (c.permissions.some((p) => set.has(p.id))) categories++;
  return { permissions: ids.filter(isKnownPermission).length, categories };
}
