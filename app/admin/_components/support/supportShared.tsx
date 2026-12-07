"use client";

import { cn } from "@/lib/utils";
import { StatusBadge } from "../dashboard/OperationalSections";

// Shared bits for Support Management and Ticket Details (M9) - badge styles
// from the approved designs `peacefully-wave-1055` / `quiet-path-6483`.

export const FOCUS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";

const PRIORITY_CLASS: Record<string, string> = {
  Low: "bg-muted text-muted-foreground",
  Medium: "bg-primary/10 text-primary",
  High: "bg-warning/15 text-warning-foreground",
  Critical: "bg-destructive/10 text-destructive",
};

export function PriorityBadge({ priority }: { priority: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold", PRIORITY_CLASS[priority] ?? PRIORITY_CLASS.Low)}>
      {priority}
    </span>
  );
}

const STATUS_TONE: Record<string, "success" | "warning" | "destructive" | "neutral"> = {
  Open: "warning",
  "In Progress": "warning",
  "Waiting for Customer": "neutral",
  Resolved: "success",
  Closed: "neutral",
};

export function TicketStatusBadge({ status }: { status: string }) {
  return <StatusBadge status={status} tone={STATUS_TONE[status] ?? "neutral"} />;
}

export function ticketDate(ts: number | null | undefined) {
  if (!ts) return "—";
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
