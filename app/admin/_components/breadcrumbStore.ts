"use client";

import { useEffect, useSyncExternalStore } from "react";

// Tiny store that lets a page supply a dynamic breadcrumb label (e.g. the
// user's name on /admin/users/:id) to the header, which otherwise only knows
// the pathname.

let label: string | null = null;
const listeners = new Set<() => void>();

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

function setLabel(next: string | null) {
  if (label === next) return;
  label = next;
  listeners.forEach((fn) => fn());
}

export function useBreadcrumbLabel() {
  return useSyncExternalStore(
    subscribe,
    () => label,
    () => null
  );
}

// Render in a page to set the dynamic breadcrumb label while it is mounted.
export function SetBreadcrumbLabel({ label: value }: { label: string }) {
  useEffect(() => {
    setLabel(value);
    return () => setLabel(null);
  }, [value]);
  return null;
}
