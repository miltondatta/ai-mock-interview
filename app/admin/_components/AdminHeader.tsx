"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Bell,
  ChevronRight,
  CircleCheck,
  CircleUserRound,
  CircleX,
  Info,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Settings,
  TriangleAlert,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { getAdminBreadcrumb } from "./adminNav";
import { adminInitials, useAdminSignOut } from "./useAdminSignOut";
import { useBreadcrumbLabel } from "./breadcrumbStore";

// Admin Header - implements the approved MagicPath "Admin Header" design
// (fierce-evening-5704) as composed in the "Admin Dashboard" design
// (calmly-soil-9279): sidebar toggles, dynamic breadcrumb, global search,
// notifications panel and profile dropdown.

const FOCUS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";
const FOCUS_POPOVER =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-popover";

/* ------------------------------ Notifications ----------------------------- */

type NotificationTone = "default" | "success" | "warning" | "destructive";

type AdminNotification = {
  id: string;
  title: string;
  description: string;
  time: string;
  unread: boolean;
  tone: NotificationTone;
};

// There is no admin notification backend yet. These are the five
// representative entries from the approved design, shown as sample content
// (clearly labelled in the panel) until a notification source exists.
const SAMPLE_NOTIFICATIONS: AdminNotification[] = [
  {
    id: "n1",
    title: "New enterprise request",
    description: "Northwind University requested a 250-seat education plan.",
    time: "4m ago",
    unread: true,
    tone: "default",
  },
  {
    id: "n2",
    title: "Payment failed",
    description: "Subscription renewal for Fieldstone Studio could not be charged.",
    time: "32m ago",
    unread: true,
    tone: "destructive",
  },
  {
    id: "n3",
    title: "Usage threshold reached",
    description: "Harborlight Labs crossed 90% of its monthly interview quota.",
    time: "1h ago",
    unread: true,
    tone: "warning",
  },
  {
    id: "n4",
    title: "System health restored",
    description: "The AI interview service recovered after a brief outage.",
    time: "3h ago",
    unread: false,
    tone: "success",
  },
  {
    id: "n5",
    title: "New admin invited",
    description: "Priya Shah accepted the invitation to join as Support Admin.",
    time: "Yesterday",
    unread: false,
    tone: "default",
  },
];

const TONE_ICON: Record<NotificationTone, React.ElementType> = {
  default: Bell,
  success: CircleCheck,
  warning: TriangleAlert,
  destructive: CircleX,
};

const TONE_CLASS: Record<NotificationTone, string> = {
  default: "bg-primary/10 text-primary",
  success: "bg-success/15 text-success",
  warning: "bg-warning/15 text-warning-foreground",
  destructive: "bg-destructive/10 text-destructive",
};

function NotificationsPanel({
  notifications,
  onMarkAllRead,
  onRead,
  onClose,
}: {
  notifications: AdminNotification[];
  onMarkAllRead: () => void;
  onRead: (id: string) => void;
  onClose: () => void;
}) {
  const unread = notifications.filter((n) => n.unread).length;
  return (
    <div
      role="menu"
      aria-label="Notifications"
      className="absolute right-0 top-full z-50 mt-2 w-[calc(100vw-2rem)] max-w-[22rem] overflow-hidden rounded-2xl border border-border bg-popover shadow-xl ring-1 ring-black/5"
    >
      <div className="flex items-center justify-between border-b border-border px-4 py-3">
        <div>
          <p className="text-sm font-semibold text-popover-foreground">Notifications</p>
          <p className="text-xs text-muted-foreground">{unread} unread</p>
        </div>
        <button
          type="button"
          onClick={onMarkAllRead}
          disabled={unread === 0}
          className={cn(
            "rounded-md px-2 py-1 text-xs font-semibold text-primary hover:bg-accent disabled:opacity-50",
            FOCUS_POPOVER
          )}
        >
          Mark all as read
        </button>
      </div>
      <div className="max-h-80 overflow-y-auto">
        {notifications.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-4 py-10 text-center">
            <Info className="size-5 text-muted-foreground" />
            <p className="text-sm text-muted-foreground">You&apos;re all caught up.</p>
          </div>
        ) : (
          notifications.map((n) => {
            const Icon = TONE_ICON[n.tone];
            return (
              <button
                key={n.id}
                type="button"
                role="menuitem"
                onClick={() => onRead(n.id)}
                className={cn(
                  "flex w-full items-start gap-3 border-b border-border/60 px-4 py-3 text-left transition-colors last:border-b-0 hover:bg-accent",
                  FOCUS_POPOVER
                )}
              >
                <span
                  className={cn(
                    "mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg",
                    TONE_CLASS[n.tone]
                  )}
                >
                  <Icon className="size-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    <span className="truncate text-sm font-semibold text-popover-foreground">{n.title}</span>
                    {n.unread && <span className="size-1.5 shrink-0 rounded-full bg-primary" aria-hidden="true" />}
                  </span>
                  <span className="mt-0.5 block text-xs leading-snug text-muted-foreground">{n.description}</span>
                  <span className="mt-1 block text-[11px] text-muted-foreground/70">{n.time}</span>
                </span>
              </button>
            );
          })
        )}
      </div>
      <div className="border-t border-border px-4 py-2.5">
        <p className="mb-1.5 text-center text-[11px] text-muted-foreground">
          Sample notifications - a notification source is not connected yet.
        </p>
        <button
          type="button"
          onClick={onClose}
          className={cn(
            "w-full rounded-lg py-1.5 text-center text-sm font-semibold text-primary hover:bg-accent",
            FOCUS_POPOVER
          )}
        >
          View all notifications
        </button>
      </div>
    </div>
  );
}

/* ------------------------------ Profile menu ------------------------------ */

function Avatar({ name, imageUrl, className }: { name: string; imageUrl?: string | null; className: string }) {
  return (
    <span className={cn("flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary/10 font-semibold text-primary", className)}>
      {imageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={imageUrl} alt="" className="size-full object-cover" />
      ) : (
        adminInitials(name)
      )}
    </span>
  );
}

function ProfileMenu({ username, imageUrl, onClose }: { username: string; imageUrl?: string | null; onClose: () => void }) {
  const { signOut, signingOut } = useAdminSignOut();
  return (
    <div
      role="menu"
      aria-label="Account menu"
      className="absolute right-0 top-full z-50 mt-2 w-64 overflow-hidden rounded-2xl border border-border bg-popover shadow-xl ring-1 ring-black/5"
    >
      <div className="flex items-center gap-3 border-b border-border px-4 py-3.5">
        <Avatar name={username} imageUrl={imageUrl} className="size-10 text-sm" />
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-popover-foreground">{username}</p>
          <p className="truncate text-xs text-muted-foreground">Admin panel account</p>
          <span className="mt-1 inline-flex items-center rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-semibold text-primary">
            Administrator
          </span>
        </div>
      </div>
      <div className="flex flex-col py-1.5">
        <Link
          href="/admin/profile"
          role="menuitem"
          onClick={onClose}
          className={cn(
            "flex items-center gap-2.5 px-4 py-2 text-left text-sm font-medium text-popover-foreground transition-colors hover:bg-accent",
            FOCUS_POPOVER
          )}
        >
          <CircleUserRound className="size-4 text-muted-foreground" /> My Profile
        </Link>
        <Link
          href="/admin/settings"
          role="menuitem"
          onClick={onClose}
          className={cn(
            "flex items-center gap-2.5 px-4 py-2 text-left text-sm font-medium text-popover-foreground transition-colors hover:bg-accent",
            FOCUS_POPOVER
          )}
        >
          <Settings className="size-4 text-muted-foreground" /> Settings
        </Link>
      </div>
      <div className="border-t border-border py-1.5">
        <button
          type="button"
          role="menuitem"
          onClick={signOut}
          disabled={signingOut}
          className={cn(
            "flex w-full items-center gap-2.5 px-4 py-2 text-left text-sm font-semibold text-destructive transition-colors hover:bg-destructive/10 disabled:opacity-50",
            FOCUS_POPOVER
          )}
        >
          <LogOut className="size-4" /> {signingOut ? "Logging out…" : "Log out"}
        </button>
      </div>
    </div>
  );
}

/* ------------------------------- Breadcrumb ------------------------------- */

function Breadcrumb() {
  const pathname = usePathname();
  const dynamicLabel = useBreadcrumbLabel();
  const trail = getAdminBreadcrumb(pathname, dynamicLabel);
  const current = trail[trail.length - 1].label;

  if (trail.length === 1) {
    return (
      <nav aria-label="Breadcrumb" className="min-w-0">
        <span className="truncate text-base font-semibold text-foreground">{current}</span>
      </nav>
    );
  }

  return (
    <nav aria-label="Breadcrumb" className="min-w-0">
      {/* Mobile: current page only */}
      <span className="block truncate text-base font-semibold text-foreground md:hidden">{current}</span>
      <ol className="hidden min-w-0 items-center gap-1.5 text-sm md:flex">
        {trail.map((crumb, i) => {
          const last = i === trail.length - 1;
          return (
            <li key={`${crumb.label}-${i}`} className="flex min-w-0 items-center gap-1.5">
              {i > 0 && <ChevronRight className="size-3.5 shrink-0 text-muted-foreground/50" aria-hidden="true" />}
              {crumb.href && !last ? (
                <Link
                  href={crumb.href}
                  className={cn("truncate font-medium text-muted-foreground hover:text-foreground", FOCUS)}
                >
                  {crumb.label}
                </Link>
              ) : (
                <span
                  aria-current={last ? "page" : undefined}
                  className={cn(
                    "truncate",
                    last ? "font-semibold text-foreground" : "font-medium text-muted-foreground"
                  )}
                >
                  {crumb.label}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/* ------------------------------ Global search ----------------------------- */

// Presentation only. There is no admin search backend yet, so the panel
// explains the planned scope (users and organizations) instead of returning
// results. `onSearch` is the hook point for wiring real search later.
function GlobalSearch({ onSearch }: { onSearch?: (query: string) => void }) {
  const [query, setQuery] = useState("");
  const [focused, setFocused] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        inputRef.current?.focus();
      }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  return (
    <form
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        onSearch?.(query.trim());
      }}
      className="relative hidden w-full max-w-sm sm:block"
    >
      <label className="relative flex items-center">
        <span className="sr-only">Search users, organizations, invoices</span>
        <Search className="pointer-events-none absolute left-3 size-4 text-muted-foreground" />
        <input
          ref={inputRef}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onKeyDown={(e) => {
            if (e.key === "Escape") inputRef.current?.blur();
          }}
          placeholder="Search users, organizations, invoices…"
          className={cn(
            "w-full rounded-xl border border-border bg-muted/60 py-2 pl-9 pr-14 text-sm text-foreground placeholder:text-muted-foreground transition-colors focus:bg-card",
            FOCUS
          )}
        />
        <kbd className="pointer-events-none absolute right-2.5 rounded-md border border-border bg-card px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground">
          ⌘K
        </kbd>
      </label>
      {focused && query.trim().length > 0 && (
        <div className="absolute left-0 right-0 top-full z-40 mt-2 overflow-hidden rounded-xl border border-border bg-popover p-4 shadow-xl ring-1 ring-black/5">
          <p className="text-sm font-medium text-popover-foreground">
            Search for &ldquo;{query.trim()}&rdquo;
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Global search across users and organizations is not available yet.
          </p>
        </div>
      )}
    </form>
  );
}

/* --------------------------------- Header --------------------------------- */

interface AdminHeaderProps {
  username: string;
  imageUrl?: string | null;
  sidebarCollapsed: boolean;
  onToggleSidebar: () => void;
  onOpenMobileNav: () => void;
}

export default function AdminHeader({
  username,
  imageUrl,
  sidebarCollapsed,
  onToggleSidebar,
  onOpenMobileNav,
}: AdminHeaderProps) {
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [notifications, setNotifications] = useState<AdminNotification[]>(SAMPLE_NOTIFICATIONS);
  const notifRef = useRef<HTMLDivElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);
  const unread = notifications.filter((n) => n.unread).length;

  // Close both panels on outside click / Escape, as in the design.
  useEffect(() => {
    function onPointerDown(e: PointerEvent) {
      const target = e.target as Node;
      if (notifRef.current && !notifRef.current.contains(target)) setNotifOpen(false);
      if (profileRef.current && !profileRef.current.contains(target)) setProfileOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setNotifOpen(false);
        setProfileOpen(false);
      }
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  return (
    <header className="sticky top-0 z-30 border-b border-border bg-background/95 backdrop-blur-sm">
      <div className="flex items-center gap-2 px-4 py-3 sm:px-6">
        <button
          type="button"
          onClick={onOpenMobileNav}
          aria-label="Open navigation menu"
          className={cn(
            "flex size-9 shrink-0 items-center justify-center rounded-lg text-foreground/70 transition-colors hover:bg-muted hover:text-foreground lg:hidden",
            FOCUS
          )}
        >
          <Menu className="size-5" />
        </button>
        <button
          type="button"
          onClick={onToggleSidebar}
          aria-pressed={!sidebarCollapsed}
          title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
          aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
          className={cn(
            "hidden size-9 shrink-0 items-center justify-center rounded-lg text-foreground/70 transition-colors hover:bg-muted hover:text-foreground lg:flex",
            FOCUS
          )}
        >
          {sidebarCollapsed ? <PanelLeftOpen className="size-[18px]" /> : <PanelLeftClose className="size-[18px]" />}
        </button>

        <Breadcrumb />

        <div className="ml-2 flex flex-1 items-center justify-end gap-3 sm:ml-4 sm:justify-between">
          <GlobalSearch />

          <div className="flex shrink-0 items-center gap-2">
            <div className="relative" ref={notifRef}>
              <button
                type="button"
                onClick={() => {
                  setNotifOpen((v) => !v);
                  setProfileOpen(false);
                }}
                aria-haspopup="menu"
                aria-expanded={notifOpen}
                aria-label={`Notifications, ${unread} unread`}
                className={cn(
                  "relative flex size-9 items-center justify-center rounded-lg text-foreground/70 transition-colors hover:bg-muted hover:text-foreground",
                  FOCUS
                )}
              >
                <Bell className="size-[18px]" />
                {unread > 0 && (
                  <span className="absolute right-1.5 top-1.5 flex size-4 items-center justify-center rounded-full bg-primary text-[9px] font-bold text-primary-foreground ring-2 ring-background">
                    {unread}
                  </span>
                )}
              </button>
              {notifOpen && (
                <NotificationsPanel
                  notifications={notifications}
                  onMarkAllRead={() => setNotifications((list) => list.map((n) => ({ ...n, unread: false })))}
                  onRead={(id) =>
                    setNotifications((list) => list.map((n) => (n.id === id ? { ...n, unread: false } : n)))
                  }
                  onClose={() => setNotifOpen(false)}
                />
              )}
            </div>

            <div className="relative" ref={profileRef}>
              <button
                type="button"
                onClick={() => {
                  setProfileOpen((v) => !v);
                  setNotifOpen(false);
                }}
                aria-haspopup="menu"
                aria-expanded={profileOpen}
                aria-label="Account menu"
                className={cn(
                  "flex items-center gap-2 rounded-lg py-1 pl-1 pr-2 transition-colors hover:bg-muted",
                  FOCUS
                )}
              >
                <Avatar name={username} imageUrl={imageUrl} className="size-8 text-xs" />
                <span className="hidden text-left leading-tight sm:block">
                  <span className="block text-sm font-semibold text-foreground">{username}</span>
                  <span className="block text-[11px] text-muted-foreground">Administrator</span>
                </span>
              </button>
              {profileOpen && <ProfileMenu username={username} imageUrl={imageUrl} onClose={() => setProfileOpen(false)} />}
            </div>
          </div>
        </div>
      </div>
    </header>
  );
}
