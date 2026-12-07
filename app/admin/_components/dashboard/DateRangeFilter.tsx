"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Calendar, Check, ChevronDown, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { DASHBOARD_RANGES, type DashboardRange } from "./ranges";

const FOCUS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";

// Date range selector from the approved dashboard design. The selected range
// lives in the URL (?range=) so the server page reloads every metric for it.
export default function DateRangeFilter({ value }: { value: DashboardRange }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const ref = useRef<HTMLDivElement>(null);
  const current = DASHBOARD_RANGES.find((r) => r.key === value) ?? DASHBOARD_RANGES[0];

  useEffect(() => {
    function onPointerDown(e: PointerEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  const select = (key: DashboardRange) => {
    setOpen(false);
    if (key === value) return;
    const params = new URLSearchParams(searchParams.toString());
    params.set("range", key);
    startTransition(() => {
      router.push(`${pathname}?${params.toString()}`, { scroll: false });
    });
  };

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-busy={pending}
        className={cn(
          "flex items-center gap-2 rounded-xl border border-border bg-card px-3.5 py-2 text-sm font-medium text-foreground shadow-xs transition-colors hover:bg-muted",
          FOCUS
        )}
      >
        {pending ? (
          <Loader2 className="size-4 animate-spin text-muted-foreground" />
        ) : (
          <Calendar className="size-4 text-muted-foreground" />
        )}
        {current.label}
        <ChevronDown className={cn("size-3.5 text-muted-foreground transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <div
          role="listbox"
          aria-label="Date range"
          className="absolute right-0 top-full z-40 mt-2 w-48 overflow-hidden rounded-xl border border-border bg-popover py-1 shadow-xl ring-1 ring-black/5"
        >
          {DASHBOARD_RANGES.map((r) => (
            <button
              key={r.key}
              type="button"
              role="option"
              aria-selected={r.key === value}
              onClick={() => select(r.key)}
              className={cn(
                "flex w-full items-center justify-between px-3.5 py-2 text-left text-sm transition-colors hover:bg-accent",
                FOCUS,
                r.key === value ? "font-semibold text-foreground" : "text-foreground/80"
              )}
            >
              {r.label}
              {r.key === value && <Check className="size-4 text-primary" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
