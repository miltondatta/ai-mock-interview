import {
  LayoutDashboard,
  Users,
  Building2,
  ShieldCheck,
  Layers,
  CreditCard,
  ChartColumn,
  ScrollText,
  Headset,
  Settings,
  CircleUserRound,
  Activity,
} from "lucide-react";
import type { ElementType } from "react";
import { findSettingsSectionByPath } from "./settings/sections";

// Single source of truth for the admin navigation (M1 - approved MagicPath
// "Admin Sidebar" design). Used by the sidebar, the header breadcrumb and the
// placeholder route for modules that are not built yet.

export type AdminNavChild = {
  name: string;
  path: string;
  icon: ElementType;
};

export type AdminNavItem = {
  name: string;
  path: string;
  icon: ElementType;
  // Existing sub-pages that must stay reachable (Settings). Shown nested under
  // the item while one of its routes is active.
  children?: AdminNavChild[];
};

export type AdminNavGroup = {
  label: string;
  // Breadcrumb-friendly version of the label.
  title: string;
  items: AdminNavItem[];
};

export const ADMIN_NAV: AdminNavGroup[] = [
  {
    label: "DASHBOARD",
    title: "Dashboard",
    items: [{ name: "Dashboard", path: "/admin", icon: LayoutDashboard }],
  },
  {
    label: "USER & ORGANIZATION MANAGEMENT",
    title: "User & Organization Management",
    items: [
      { name: "User Management", path: "/admin/users", icon: Users },
      { name: "Organizations", path: "/admin/organizations", icon: Building2 },
      { name: "Roles & Permissions", path: "/admin/roles", icon: ShieldCheck },
    ],
  },
  {
    label: "SUBSCRIPTION & REVENUE MANAGEMENT",
    title: "Subscription & Revenue Management",
    items: [
      // Existing plans manager (previously the "Subscription" menu item).
      { name: "Plans & Features", path: "/admin/subscription", icon: Layers },
      { name: "Subscriptions & Billing", path: "/admin/billing", icon: CreditCard },
      { name: "Usage & Analytics", path: "/admin/analytics", icon: ChartColumn },
    ],
  },
  {
    label: "PLATFORM MANAGEMENT",
    title: "Platform Management",
    items: [
      { name: "Activity & Audit Logs", path: "/admin/audit-logs", icon: ScrollText },
      { name: "Support Management", path: "/admin/support", icon: Headset },
      { name: "System Health", path: "/admin/system-health", icon: Activity },
    ],
  },
  {
    label: "CONFIGURATION",
    title: "Configuration",
    items: [
      // M10: the 11 settings sections are navigated inside the Settings page
      // (approved SettingsNav), so the sidebar shows a single item.
      { name: "Settings", path: "/admin/settings", icon: Settings },
    ],
  },
  {
    label: "ACCOUNT",
    title: "Account",
    items: [{ name: "My Profile", path: "/admin/profile", icon: CircleUserRound }],
  },
];

export function isNavPathActive(pathname: string | null, path: string) {
  if (!pathname) return false;
  if (path === "/admin") return pathname === "/admin";
  return pathname === path || pathname.startsWith(path + "/");
}

export type AdminCrumb = { label: string; href?: string };

// Builds the breadcrumb trail for the active route, e.g.
// Admin › User & Organization Management › User Management.
// `dynamicLabel` is an optional page-supplied label (e.g. a user's name) for
// routes with dynamic segments.
export function getAdminBreadcrumb(pathname: string | null, dynamicLabel?: string | null): AdminCrumb[] {
  for (const group of ADMIN_NAV) {
    for (const item of group.items) {
      if (!isNavPathActive(pathname, item.path)) continue;
      if (item.path === "/admin") return [{ label: "Dashboard" }];
      const trail: AdminCrumb[] = [{ label: "Admin", href: "/admin" }, { label: group.title }];
      const child = item.children?.find((c) => isNavPathActive(pathname, c.path));
      if (child) {
        trail.push({ label: item.name }, { label: child.name });
        return trail;
      }

      // User Management sub-routes (M2, M3).
      if (item.path === "/admin/users" && pathname && pathname !== "/admin/users") {
        const rest = pathname.slice("/admin/users/".length).split("/").filter(Boolean);
        if (rest[0] === "invitations") {
          trail.push({ label: "Invitation Management" });
          return trail;
        }
        trail.push({ label: item.name, href: item.path });
        if (rest[0] === "import") {
          trail.push({ label: "Bulk Import" });
        } else if (rest[0] === "new") {
          trail.push({ label: "Create User" });
        } else if (rest[0]) {
          const name = dynamicLabel || "User Details";
          if (rest[1] === "edit") {
            trail.push({ label: name, href: `/admin/users/${rest[0]}` }, { label: "Edit User" });
          } else {
            trail.push({ label: name });
          }
        }
        return trail;
      }

      // Organization Management sub-routes (M4).
      if (item.path === "/admin/organizations" && pathname && pathname !== "/admin/organizations") {
        const rest = pathname.slice("/admin/organizations/".length).split("/").filter(Boolean);
        trail.push({ label: item.name, href: item.path });
        if (rest[0] === "new") {
          trail.push({ label: "Create Organization" });
        } else if (rest[0] === "departments") {
          trail.push({ label: "Departments & Teams" });
        } else if (rest[0] === "seats") {
          trail.push({ label: "Seat Allocation" });
        } else if (rest[0]) {
          const name = dynamicLabel || "Organization Details";
          if (rest[1] === "edit") {
            trail.push({ label: name, href: `/admin/organizations/${rest[0]}` }, { label: "Edit Organization" });
          } else {
            trail.push({ label: name });
          }
        }
        return trail;
      }

      // Roles & Permissions screens (M6).
      if (item.path === "/admin/roles" && pathname) {
        const rest = pathname.slice("/admin/roles".length).split("/").filter(Boolean);
        trail.push({ label: item.name, href: item.path });
        if (rest[0] === "new") trail.push({ label: "Create Role" });
        else if (rest[0] === "permissions") trail.push({ label: "Permission Matrix" });
        else if (rest[0] === "assignments") trail.push({ label: "Role Assignment" });
        else if (rest[0] && rest[1] === "edit") trail.push({ label: "Edit Role" });
        else trail.push({ label: "Role Directory" });
        return trail;
      }

      // Subscription Plans & Entitlements screens (M7).
      if (item.path === "/admin/subscription" && pathname) {
        const rest = pathname.slice("/admin/subscription".length).split("/").filter(Boolean);
        trail.push({ label: item.name, href: item.path });
        if (rest[0] === "new") trail.push({ label: "Create Plan" });
        else if (rest[0] === "entitlements") trail.push({ label: "Feature Entitlement Matrix" });
        else if (rest[0] && rest[1] === "edit") trail.push({ label: "Edit Plan" });
        else trail.push({ label: "Subscription Plan Directory" });
        return trail;
      }

      // Subscriptions & Billing screens (M8).
      if (item.path === "/admin/billing" && pathname) {
        const rest = pathname.slice("/admin/billing".length).split("/").filter(Boolean);
        trail.push({ label: item.name, href: item.path });
        trail.push({ label: rest[0] === "enterprise" ? "Enterprise Contracts & Billing" : "Subscription Management" });
        return trail;
      }

      // Settings sections (M10): Admin › Configuration › Settings › <section>.
      if (item.path === "/admin/settings") {
        const section = findSettingsSectionByPath(pathname);
        trail.push(section ? { label: item.name, href: "/admin/settings/general" } : { label: item.name });
        if (section) trail.push({ label: section.name });
        return trail;
      }

      // My Profile (M10): Admin › Account › My Profile › Change Password.
      if (item.path === "/admin/profile" && pathname?.startsWith("/admin/profile/change-password")) {
        trail.push({ label: item.name, href: item.path }, { label: "Change Password" });
        return trail;
      }

      // Platform Management screens (M9).
      if (item.path === "/admin/analytics") {
        trail.push({ label: item.name, href: item.path }, { label: "Usage Analytics" });
        return trail;
      }
      if (item.path === "/admin/support" && pathname) {
        const rest = pathname.slice("/admin/support".length).split("/").filter(Boolean);
        trail.push({ label: item.name, href: item.path });
        trail.push({ label: rest[0] ? dynamicLabel || "Ticket Details" : "Support Directory" });
        return trail;
      }
      if (item.path === "/admin/system-health") {
        trail.push({ label: "System Health Overview" });
        return trail;
      }

      trail.push({ label: item.name });
      return trail;
    }
  }
  // Routes outside the navigation (e.g. the existing Jobs page).
  if (pathname?.startsWith("/admin/jobs")) return [{ label: "Admin", href: "/admin" }, { label: "Jobs" }];
  return [{ label: "Admin" }];
}
