"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

// Existing admin sign-out flow (previously inlined in AdminShell's
// SignOutButton): ends the admin session via /api/admin/logout and returns
// to the admin login page. Shared by the sidebar and the header profile menu.
export function useAdminSignOut() {
  const router = useRouter();
  const [signingOut, setSigningOut] = useState(false);

  const signOut = async () => {
    setSigningOut(true);
    try {
      await fetch("/api/admin/logout", { method: "POST" });
      router.replace("/admin/login");
      router.refresh();
    } finally {
      setSigningOut(false);
    }
  };

  return { signOut, signingOut };
}

export function adminInitials(username: string) {
  const parts = username.trim().split(/[\s._-]+/).filter(Boolean);
  if (parts.length === 0) return "A";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}
