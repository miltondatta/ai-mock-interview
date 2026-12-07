"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { SETTINGS_SECTIONS, findSettingsSectionByPath } from "./sections";

const FOCUS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card";

// Settings category navigation (approved SettingsNav design).
export default function SettingsNav() {
  const active = findSettingsSectionByPath(usePathname());
  return (
    <nav
      aria-label="Settings sections"
      className="flex w-full shrink-0 flex-col gap-0.5 self-start rounded-2xl border border-border bg-card p-2 shadow-sm sm:sticky sm:top-20 sm:w-60"
    >
      {SETTINGS_SECTIONS.map((s) => {
        const Icon = s.icon;
        const isActive = active?.id === s.id;
        return (
          <Link
            key={s.id}
            href={s.path}
            aria-current={isActive ? "page" : undefined}
            className={cn(
              "flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm font-medium transition-colors",
              isActive ? "bg-primary/10 text-primary" : "text-foreground/80 hover:bg-muted",
              FOCUS
            )}
          >
            <Icon className="size-4 shrink-0" />
            <span className="truncate">{s.name}</span>
          </Link>
        );
      })}
    </nav>
  );
}
