"use client";

import React, { useState } from "react";
import Link from "next/link";
import AdminSidebar from "./AdminSidebar";
import AdminHeader from "./AdminHeader";

// Admin layout shell (M1): approved MagicPath Admin Sidebar + Admin Header
// around every protected admin page. Authentication is unchanged - the
// protected layout still verifies the admin session before rendering this.

interface AdminShellProps {
  // Name shown in the header/sidebar: the M10 profile display name, else the username.
  username: string;
  imageUrl?: string | null;
  mustChangePassword?: boolean;
  children: React.ReactNode;
}

export default function AdminShell({ username, imageUrl, mustChangePassword, children }: AdminShellProps) {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  return (
    <div className="flex min-h-screen w-full bg-background">
      <AdminSidebar
        username={username}
        imageUrl={imageUrl}
        collapsed={sidebarCollapsed}
        mobileOpen={mobileNavOpen}
        onCloseMobile={() => setMobileNavOpen(false)}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <AdminHeader
          username={username}
          imageUrl={imageUrl}
          sidebarCollapsed={sidebarCollapsed}
          onToggleSidebar={() => setSidebarCollapsed((v) => !v)}
          onOpenMobileNav={() => setMobileNavOpen(true)}
        />

        {mustChangePassword && (
          <div className="border-b border-warning/30 bg-warning/10 px-4 py-2.5 text-sm text-warning-foreground sm:px-6">
            You&apos;re still using the temporary password.{" "}
            <Link href="/admin/profile/change-password" className="font-semibold underline underline-offset-2">
              Change it now
            </Link>
            .
          </div>
        )}

        <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">{children}</main>
      </div>
    </div>
  );
}
