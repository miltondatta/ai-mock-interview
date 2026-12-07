"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Building2, Lock, Mail, RefreshCw, Send, TriangleAlert, User } from "lucide-react";
import { cn } from "@/lib/utils";
import { TICKET_PRIORITIES, TICKET_STATUSES } from "@/convex/platformCatalog";
import ConfirmDialog from "../ConfirmDialog";
import { SetBreadcrumbLabel } from "../breadcrumbStore";
import { postJson } from "../roles/rbacClient";
import { ToastBanner, type Toast } from "../roles/RoleBadges";
import { FOCUS, PriorityBadge, TicketStatusBadge, ticketDate } from "./supportShared";

// Ticket Details (M9) - approved MagicPath design `quiet-path-6483`.
// Responses are stored on the ticket as customer-visible messages but are
// not delivered: VivaLoops has no email/notification service. Internal notes
// are never customer-visible.

const FIELD = `rounded-lg border border-border bg-card px-2.5 py-2 text-sm text-foreground disabled:opacity-60 ${FOCUS}`;

type Message = {
  _id: string;
  kind: "request" | "response" | "note" | "event";
  author: string;
  body: string;
  fromStatus: string | null;
  toStatus: string | null;
  delivery: string | null;
  createdAt: number;
};

type TicketResponse = {
  ticket: {
    _id: string;
    ticketNumber: string;
    subject: string;
    description: string;
    category: string;
    priority: string;
    status: string;
    channel: string;
    requesterName: string;
    requesterEmail: string;
    requesterRegistered: boolean;
    organizationName: string | null;
    assigneeKey: string | null;
    assigneeLabel: string | null;
    resolution: string | null;
    createdBy: string;
    createdAt: number;
    updatedAt: number;
  };
  messages: Message[];
  assignees: { key: string; label: string }[];
  access: { canUpdate: boolean; canAssign: boolean; canManage: boolean };
  deliveryAvailable: boolean;
};

export default function TicketDetails({ id }: { id: string }) {
  const router = useRouter();
  const [data, setData] = useState<TicketResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reply, setReply] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [pendingStatus, setPendingStatus] = useState<string | null>(null);
  const [resolution, setResolution] = useState("");
  const [toast, setToast] = useState<Toast | null>(null);

  const load = useCallback(async () => {
    setError(null);
    const res = await fetch(`/api/admin/support/${encodeURIComponent(id)}`, { cache: "no-store" });
    const json = await res.json().catch(() => ({}));
    if (res.status === 401) return router.replace("/admin/login");
    if (!res.ok) return setError(json?.error || "Unable to load the ticket.");
    setData(json as TicketResponse);
  }, [id, router]);

  useEffect(() => {
    void load();
  }, [load]);

  function flash(t: Toast) {
    setToast(t);
    setTimeout(() => setToast(null), 3600);
  }

  async function act(key: string, body: Record<string, unknown>, success: string) {
    setBusy(key);
    const { res, data: json } = await postJson(`/api/admin/support/${encodeURIComponent(id)}`, body);
    setBusy(null);
    if (res.status === 401) {
      router.replace("/admin/login");
      return false;
    }
    if (!res.ok) {
      flash({ tone: "error", text: json?.error || "The ticket wasn't updated." });
      return false;
    }
    flash({ tone: "success", text: success });
    await load();
    return true;
  }

  async function sendReply() {
    if (!reply.trim()) return;
    const ok = await act("reply", { action: "respond", body: reply }, "Response saved to the ticket. It was not emailed: no email service is configured.");
    if (ok) setReply("");
  }

  async function addNote() {
    if (!note.trim()) return;
    const ok = await act("note", { action: "note", body: note }, "Internal note added.");
    if (ok) setNote("");
  }

  if (error) {
    return (
      <div className="mx-auto flex max-w-5xl flex-col items-center gap-3 rounded-2xl border border-border bg-card p-10 text-center">
        <p className="text-sm text-destructive">{error}</p>
        <div className="flex gap-2">
          <Link href="/admin/support" className={cn("rounded-xl border border-border bg-card px-4 py-2 text-sm font-semibold hover:bg-muted", FOCUS)}>
            Back to tickets
          </Link>
          <button
            type="button"
            onClick={() => void load()}
            className={cn("flex items-center gap-2 rounded-xl border border-border bg-card px-4 py-2 text-sm font-semibold hover:bg-muted", FOCUS)}
          >
            <RefreshCw className="size-4" /> Try again
          </button>
        </div>
      </div>
    );
  }
  if (!data) {
    return (
      <div className="mx-auto flex max-w-5xl flex-col gap-4">
        <div className="h-12 w-2/3 animate-pulse rounded-xl bg-muted/60" />
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          <div className="h-80 animate-pulse rounded-2xl bg-muted/60 lg:col-span-2" />
          <div className="h-80 animate-pulse rounded-2xl bg-muted/60" />
        </div>
      </div>
    );
  }

  const t = data.ticket;
  const conversation = data.messages.filter((m) => m.kind === "request" || m.kind === "response");
  const notes = data.messages.filter((m) => m.kind === "note");
  const history = data.messages.filter((m) => m.kind === "event");
  const closed = t.status === "Closed";
  // Closing and reopening need support.manage; other moves need support.update.
  const statusAllowed = (s: string) => (s === "Closed" || closed ? data.access.canManage : data.access.canUpdate);

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-5">
      <SetBreadcrumbLabel label={t.ticketNumber} />
      <Link href="/admin/support" className={cn("inline-flex w-fit items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground", FOCUS)}>
        <ArrowLeft className="size-3.5" /> All tickets
      </Link>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-bold tracking-tight text-foreground">{t.subject}</h1>
            <PriorityBadge priority={t.priority} />
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            {t.ticketNumber} · Created {ticketDate(t.createdAt)} · Updated {ticketDate(t.updatedAt)}
          </p>
        </div>
      </div>

      <ToastBanner toast={toast} />

      {!data.deliveryAvailable && (
        <div className="flex items-start gap-2 rounded-xl border border-warning/30 bg-warning/10 px-4 py-2.5 text-xs font-medium text-warning-foreground">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" />
          <span>
            No email or notification service is configured, so responses are saved to this ticket but not sent to the customer. Contact the customer
            directly at {t.requesterEmail}.
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <div className="flex flex-col gap-5 lg:col-span-2">
          <section className="rounded-2xl border border-border bg-card p-5 shadow-sm">
            <h2 className="mb-2 text-sm font-bold text-foreground">Issue Description</h2>
            <p className="whitespace-pre-wrap text-sm text-foreground/80">{t.description}</p>
            <p className="mt-3 text-[11px] text-muted-foreground">
              {t.category} · received via {t.channel.toLowerCase()} · logged by {t.createdBy}. Attachments aren&apos;t supported yet.
            </p>
          </section>

          <section className="rounded-2xl border border-border bg-card p-5 shadow-sm">
            <h2 className="mb-3 text-sm font-bold text-foreground">Conversation History</h2>
            <div className="flex flex-col gap-3">
              {conversation.map((m) => (
                <div key={m._id} className={cn("flex", m.kind === "response" ? "justify-end" : "justify-start")}>
                  <div className={cn("max-w-[80%] rounded-xl px-3.5 py-2.5 text-sm", m.kind === "response" ? "bg-primary/10 text-foreground" : "bg-muted/40 text-foreground")}>
                    <p className="mb-0.5 text-[11px] font-semibold text-muted-foreground">
                      {m.author} · {ticketDate(m.createdAt)}
                      {m.kind === "response" && m.delivery === "not_sent" && <span className="ml-1.5 font-normal">· not delivered</span>}
                    </p>
                    <p className="whitespace-pre-wrap">{m.body}</p>
                  </div>
                </div>
              ))}
            </div>
            {!closed && data.access.canUpdate && (
              <div className="mt-4 flex gap-2">
                <input
                  value={reply}
                  onChange={(e) => setReply(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && !busy && void sendReply()}
                  placeholder="Reply to customer…"
                  maxLength={5000}
                  className={`flex-1 rounded-xl border border-border bg-card px-3.5 py-2.5 text-sm text-foreground ${FOCUS}`}
                />
                <button
                  type="button"
                  onClick={() => void sendReply()}
                  disabled={!reply.trim() || busy !== null}
                  className={cn(
                    "flex items-center gap-1.5 rounded-xl bg-primary px-3.5 py-2.5 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50",
                    FOCUS
                  )}
                >
                  <Send className="size-4" /> {busy === "reply" ? "Saving…" : "Send"}
                </button>
              </div>
            )}
            {closed && <p className="mt-4 text-xs text-muted-foreground">This ticket is closed. Reopen it to respond.</p>}
          </section>

          <section className="rounded-2xl border border-border bg-card p-5 shadow-sm">
            <h2 className="mb-3 flex items-center gap-1.5 text-sm font-bold text-foreground">
              <Lock className="size-4" /> Internal Notes <span className="text-xs font-normal text-muted-foreground">(not visible to customer)</span>
            </h2>
            <div className="flex flex-col gap-2">
              {notes.map((n) => (
                <div key={n._id} className="rounded-xl border border-warning/20 bg-warning/5 px-3.5 py-2.5 text-sm">
                  <p className="mb-0.5 text-[11px] font-semibold text-muted-foreground">
                    {n.author} · {ticketDate(n.createdAt)}
                  </p>
                  <p className="whitespace-pre-wrap text-foreground/80">{n.body}</p>
                </div>
              ))}
              {notes.length === 0 && <p className="text-xs text-muted-foreground">No internal notes yet.</p>}
            </div>
            {data.access.canUpdate && (
              <div className="mt-3 flex gap-2">
                <input
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && !busy && void addNote()}
                  placeholder="Add an internal note…"
                  maxLength={5000}
                  className={`flex-1 rounded-xl border border-border bg-card px-3.5 py-2.5 text-sm text-foreground ${FOCUS}`}
                />
                <button
                  type="button"
                  onClick={() => void addNote()}
                  disabled={!note.trim() || busy !== null}
                  className={cn("rounded-xl border border-border bg-card px-3.5 py-2.5 text-sm font-semibold text-foreground hover:bg-muted disabled:opacity-50", FOCUS)}
                >
                  {busy === "note" ? "Adding…" : "Add Note"}
                </button>
              </div>
            )}
          </section>

          {t.resolution && (
            <section className="rounded-2xl border border-success/30 bg-success/5 p-5">
              <h2 className="mb-2 text-sm font-bold text-success">Resolution Details</h2>
              <p className="whitespace-pre-wrap text-sm text-foreground/80">{t.resolution}</p>
            </section>
          )}
        </div>

        <div className="flex flex-col gap-5">
          <section className="rounded-2xl border border-border bg-card p-5 shadow-sm">
            <h2 className="mb-3 text-sm font-bold text-foreground">Status &amp; Assignment</h2>
            <div className="flex flex-col gap-3 text-sm">
              <div>
                <TicketStatusBadge status={t.status} />
              </div>
              <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
                Change Status
                <select
                  value={t.status}
                  disabled={busy !== null || !(data.access.canUpdate || data.access.canManage)}
                  onChange={(e) => {
                    setResolution(t.resolution ?? "");
                    setPendingStatus(e.target.value);
                  }}
                  className={FIELD}
                >
                  {TICKET_STATUSES.map((s) => (
                    <option key={s} value={s} disabled={s !== t.status && !statusAllowed(s)}>
                      {s}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
                Priority
                <select
                  value={t.priority}
                  disabled={busy !== null || !data.access.canUpdate}
                  onChange={(e) => void act("priority", { action: "update", priority: e.target.value }, `Priority changed to ${e.target.value}.`)}
                  className={FIELD}
                >
                  {TICKET_PRIORITIES.map((p) => (
                    <option key={p}>{p}</option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
                Assigned Agent
                <select
                  value={t.assigneeKey ?? ""}
                  disabled={busy !== null || !data.access.canAssign}
                  onChange={(e) => {
                    const label = data.assignees.find((a) => a.key === e.target.value)?.label;
                    void act("assign", { action: "update", assigneeKey: e.target.value }, label ? `Assigned to ${label}.` : "Ticket unassigned.");
                  }}
                  className={FIELD}
                >
                  <option value="">Unassigned</option>
                  {t.assigneeKey && !data.assignees.some((a) => a.key === t.assigneeKey) && (
                    <option value={t.assigneeKey}>{t.assigneeLabel ?? t.assigneeKey}</option>
                  )}
                  {data.assignees.map((a) => (
                    <option key={a.key} value={a.key}>
                      {a.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </section>

          <section className="rounded-2xl border border-border bg-card p-5 shadow-sm">
            <h2 className="mb-3 text-sm font-bold text-foreground">Customer Information</h2>
            <div className="flex items-start gap-2 text-sm">
              <User className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
              <div className="min-w-0">
                <p className="font-medium text-foreground">{t.requesterName}</p>
                <p className="flex items-center gap-1 break-all text-xs text-muted-foreground">
                  <Mail className="size-3 shrink-0" /> {t.requesterEmail}
                </p>
                <p className="mt-0.5 text-[11px] text-muted-foreground">{t.requesterRegistered ? "Registered VivaLoops user" : "No VivaLoops account"}</p>
              </div>
            </div>
            {t.organizationName && (
              <div className="mt-3 flex items-start gap-2 text-sm">
                <Building2 className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                <div>
                  <p className="text-xs text-muted-foreground">Organization</p>
                  <p className="font-medium text-foreground">{t.organizationName}</p>
                </div>
              </div>
            )}
          </section>

          <section className="rounded-2xl border border-border bg-card p-5 shadow-sm">
            <h2 className="mb-3 text-sm font-bold text-foreground">Status Changes</h2>
            <ol className="flex flex-col gap-3 border-l border-border pl-4">
              {history.map((h) => (
                <li key={h._id} className="relative text-xs">
                  <span className="absolute -left-[21px] top-1 size-2 rounded-full bg-primary" aria-hidden="true" />
                  <p className="font-medium text-foreground">
                    {h.toStatus ? (h.fromStatus ? `${h.fromStatus} → ${h.toStatus}` : `${h.body} · ${h.toStatus}`) : h.body}
                  </p>
                  <p className="text-muted-foreground">
                    {h.author} · {ticketDate(h.createdAt)}
                  </p>
                </li>
              ))}
            </ol>
          </section>
        </div>
      </div>

      {pendingStatus && (
        <ConfirmDialog
          title={`Change status to "${pendingStatus}"?`}
          description={
            <span className="flex flex-col gap-3">
              <span>The internal timeline will reflect this change immediately. The customer is not notified (no email service is configured).</span>
              {(pendingStatus === "Resolved" || pendingStatus === "Closed") && (
                <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
                  Resolution details (optional)
                  <textarea rows={3} value={resolution} maxLength={5000} onChange={(e) => setResolution(e.target.value)} className={FIELD} />
                </label>
              )}
            </span>
          }
          confirmLabel="Change status"
          busy={busy === "status"}
          onCancel={() => setPendingStatus(null)}
          onConfirm={async () => {
            const target = pendingStatus;
            const withResolution = target === "Resolved" || target === "Closed";
            const ok = await act(
              "status",
              { action: "update", status: target, ...(withResolution ? { resolution } : {}) },
              `Status changed to ${target}.`
            );
            if (ok) setPendingStatus(null);
          }}
        />
      )}
    </div>
  );
}
