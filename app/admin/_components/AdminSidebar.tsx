"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronDown, LogOut, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { ADMIN_NAV, isNavPathActive, type AdminNavItem } from "./adminNav";
import { adminInitials, useAdminSignOut } from "./useAdminSignOut";

// Admin Sidebar - implements the approved MagicPath "Admin Sidebar" design
// (rapidly-village-1054) as composed in the "Admin Dashboard" design
// (calmly-soil-9279): grouped navigation with expandable group labels, a
// collapsed (icon-only) desktop mode and a mobile drawer.

const FOCUS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:ring-offset-2 focus-visible:ring-offset-sidebar";

function Brand({ collapsed }: { collapsed: boolean }) {
  return (
    <div className={cn("flex items-center gap-2.5 px-4 py-5", collapsed && "justify-center px-2")}>
      <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-sidebar-primary text-sm font-extrabold text-sidebar-primary-foreground">
        V
      </div>
      {!collapsed && (
        <div className="min-w-0">
          <p className="truncate text-[15px] font-bold leading-tight text-sidebar-foreground">VivaLoops</p>
          <p className="truncate text-[11px] font-medium leading-tight text-sidebar-foreground/55">
            Admin Panel
          </p>
        </div>
      )}
    </div>
  );
}

function NavItemLink({
  item,
  active,
  collapsed,
  onNavigate,
}: {
  item: AdminNavItem;
  active: boolean;
  collapsed: boolean;
  onNavigate?: () => void;
}) {
  const Icon = item.icon;
  return (
    <Link
      href={item.path}
      onClick={onNavigate}
      title={collapsed ? item.name : undefined}
      aria-current={active ? "page" : undefined}
      className={cn(
        "group relative flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors",
        FOCUS,
        collapsed && "justify-center px-0",
        active
          ? "bg-sidebar-primary text-sidebar-primary-foreground shadow-sm"
          : "text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
      )}
    >
      <Icon className="size-[18px] shrink-0" />
      {!collapsed && <span className="truncate">{item.name}</span>}
      {collapsed && (
        <span className="pointer-events-none absolute left-full z-50 ml-2 hidden whitespace-nowrap rounded-md bg-popover px-2.5 py-1.5 text-xs font-medium text-popover-foreground shadow-lg ring-1 ring-border group-hover:block">
          {item.name}
        </span>
      )}
    </Link>
  );
}

function NavGroups({
  collapsed,
  collapsedGroups,
  onToggleGroup,
  onNavigate,
}: {
  collapsed: boolean;
  collapsedGroups: Set<string>;
  onToggleGroup: (label: string) => void;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();

  return (
    <nav aria-label="Admin navigation" className="flex flex-1 flex-col gap-0.5 overflow-y-auto px-3 pb-2">
      {ADMIN_NAV.map((group) => {
        const isOpen = !collapsedGroups.has(group.label);
        return (
          <div key={group.label}>
            {collapsed ? (
              <div className="mx-3 mt-4 border-t border-sidebar-border first:mt-1 first:border-t-0" />
            ) : (
              <button
                type="button"
                onClick={() => onToggleGroup(group.label)}
                aria-expanded={isOpen}
                className={cn(
                  "mt-4 flex w-full items-center justify-between rounded-md px-3 py-1.5 text-left text-[11px] font-semibold tracking-wide text-sidebar-foreground/45 transition-colors hover:text-sidebar-foreground/70",
                  FOCUS
                )}
              >
                <span className="truncate">{group.label}</span>
                <ChevronDown
                  className={cn("size-3.5 shrink-0 transition-transform", !isOpen && "-rotate-90")}
                />
              </button>
            )}
            {(collapsed || isOpen) && (
              <div className="flex flex-col gap-0.5">
                {group.items.map((item) => {
                  const active = isNavPathActive(pathname, item.path);
                  return (
                    <div key={item.path} className="flex flex-col gap-0.5">
                      <NavItemLink
                        item={item}
                        active={active}
                        collapsed={collapsed}
                        onNavigate={onNavigate}
                      />
                      {/* Existing Settings sub-pages stay reachable while in Settings. */}
                      {item.children && active && !collapsed && (
                        <div className="my-1 ml-5 flex flex-col gap-0.5 border-l border-sidebar-border pl-3">
                          {item.children.map((child) => {
                            const ChildIcon = child.icon;
                            const childActive = isNavPathActive(pathname, child.path);
                            return (
                              <Link
                                key={child.path}
                                href={child.path}
                                onClick={onNavigate}
                                aria-current={childActive ? "page" : undefined}
                                className={cn(
                                  "flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] font-medium transition-colors",
                                  FOCUS,
                                  childActive
                                    ? "bg-sidebar-accent text-sidebar-accent-foreground"
                                    : "text-sidebar-foreground/65 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                                )}
                              >
                                <ChildIcon className="size-4 shrink-0" />
                                <span className="truncate">{child.name}</span>
                              </Link>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </nav>
  );
}

function AccountFooter({ collapsed, username, imageUrl }: { collapsed: boolean; username: string; imageUrl?: string | null }) {
  const { signOut, signingOut } = useAdminSignOut();
  return (
    <div
      className={cn(
        "flex items-center gap-3 border-t border-sidebar-border px-4 py-4",
        collapsed && "justify-center px-2"
      )}
    >
      <div
        title={collapsed ? username : undefined}
        className="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-sidebar-accent text-xs font-semibold text-sidebar-accent-foreground ring-2 ring-sidebar-border"
      >
        {imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={imageUrl} alt="" className="size-full object-cover" />
        ) : (
          adminInitials(username)
        )}
      </div>
      {!collapsed && (
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-sidebar-foreground">{username}</p>
          <p className="truncate text-xs text-sidebar-foreground/55">Administrator</p>
        </div>
      )}
      {!collapsed && (
        <button
          type="button"
          onClick={signOut}
          disabled={signingOut}
          title="Sign out"
          aria-label="Sign out"
          className={cn(
            "flex size-8 shrink-0 items-center justify-center rounded-lg text-sidebar-foreground/60 transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground disabled:opacity-50",
            FOCUS
          )}
        >
          <LogOut className="size-4" />
        </button>
      )}
    </div>
  );
}

interface AdminSidebarProps {
  username: string;
  imageUrl?: string | null;
  collapsed: boolean;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export default function AdminSidebar({ username, imageUrl, collapsed, mobileOpen, onCloseMobile }: AdminSidebarProps) {
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(() => new Set());

  const toggleGroup = (label: string) => {
    setCollapsedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(label)) next.delete(label);
      else next.add(label);
      return next;
    });
  };

  return (
    <>
      {/* Desktop sidebar */}
      <aside
        className={cn(
          "sticky top-0 hidden h-screen shrink-0 flex-col border-r border-sidebar-border bg-sidebar transition-[width] duration-200 lg:flex",
          collapsed ? "w-[76px]" : "w-[272px]"
        )}
      >
        <Brand collapsed={collapsed} />
        <NavGroups collapsed={collapsed} collapsedGroups={collapsedGroups} onToggleGroup={toggleGroup} />
        <AccountFooter collapsed={collapsed} username={username} imageUrl={imageUrl} />
      </aside>

      {/* Mobile / tablet drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div
            className="absolute inset-0 bg-black/40 animate-in fade-in duration-150"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside
            role="dialog"
            aria-modal="true"
            aria-label="Admin navigation"
            className="absolute inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col bg-sidebar animate-in slide-in-from-left duration-200"
          >
            <div className="flex items-center justify-between pr-3">
              <Brand collapsed={false} />
              <button
                type="button"
                onClick={onCloseMobile}
                aria-label="Close navigation menu"
                className={cn(
                  "flex size-8 items-center justify-center rounded-lg text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
                  FOCUS
                )}
              >
                <X className="size-[18px]" />
              </button>
            </div>
            <NavGroups
              collapsed={false}
              collapsedGroups={collapsedGroups}
              onToggleGroup={toggleGroup}
              onNavigate={onCloseMobile}
            />
            <AccountFooter collapsed={false} username={username} imageUrl={imageUrl} />
          </aside>
        </div>
      )}
    </>
  );
}
