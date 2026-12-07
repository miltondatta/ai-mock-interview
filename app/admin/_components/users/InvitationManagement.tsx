"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CircleCheck,
  CircleX,
  Eye,
  LoaderCircle,
  Mail,
  MailPlus,
  RefreshCw,
  Send,
  ShieldX,
  Upload,
  UserRound,
  UserRoundX,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { AdminInvitationRow, AdminInvitationStatus } from "@/lib/adminInvitations";
import { INVITATION_EXPIRY_DAYS, isValidEmail } from "@/lib/adminImport";
import ConfirmDialog from "../ConfirmDialog";
import { formatDate, formatDateTime } from "../../_lib/format";

// Invitation Management - approved MagicPath design "swift-shadow-4816".
// Lists Clerk application invitations with their actual Clerk status.

const FOCUS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";
const FOCUS_CARD =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card";

const TABS: AdminInvitationStatus[] = ["Pending", "Accepted", "Expired", "Revoked"];

const STATUS_TONE: Record<AdminInvitationStatus, string> = {
  Pending: "bg-warning/15 text-warning-foreground",
  Accepted: "bg-success/15 text-success",
  Expired: "bg-muted text-muted-foreground",
  Revoked: "bg-destructive/10 text-destructive",
};

function InvitationBadge({ status }: { status: AdminInvitationStatus }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold", STATUS_TONE[status])}>
      <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />
      {status}
    </span>
  );
}

const canResend = (i: AdminInvitationRow) => (i.status === "Pending" || i.status === "Expired") && !i.recipientUserId;
const canRevoke = (i: AdminInvitationRow) => i.status === "Pending";

/* --------------------------------- Drawer --------------------------------- */

function DetailsDrawer({
  invitation,
  onClose,
  onResend,
  onRevoke,
}: {
  invitation: AdminInvitationRow;
  onClose: () => void;
  onResend: () => void;
  onRevoke: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const rows: [string, React.ReactNode][] = [
    ["Recipient", invitation.recipientName ?? "—"],
    ["Role", invitation.role ?? "—"],
    ["Organization", "—"],
    ["Invited By", invitation.invitedBy ?? "—"],
    ["Source", invitation.source === "Clerk" ? "Clerk Dashboard / other" : invitation.source],
    ["Sent", formatDateTime(invitation.invitedAt)],
    ["Expires", invitation.expiresAt ? formatDateTime(invitation.expiresAt) : "—"],
  ];
  if (invitation.resent) rows.push(["Resent", "Yes - replaces an earlier invitation"]);

  return (
    <div className="fixed inset-0 z-[60] flex justify-end">
      <div className="absolute inset-0 bg-black/40" onClick={onClose} aria-hidden="true" />
      <aside role="dialog" aria-modal="true" aria-label="Invitation details" className="relative flex h-full w-full max-w-sm flex-col bg-card shadow-2xl">
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <h2 className="text-base font-bold text-foreground">Invitation Details</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className={cn("flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted", FOCUS_CARD)}
          >
            <X className="size-4" />
          </button>
        </div>
        <div className="flex flex-1 flex-col gap-5 overflow-y-auto px-5 py-5">
          <div className="flex items-center gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
              <Mail className="size-4" />
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-foreground">{invitation.email}</p>
              <InvitationBadge status={invitation.status} />
            </div>
          </div>
          <dl className="flex flex-col divide-y divide-border rounded-xl border border-border">
            {rows.map(([label, value]) => (
              <div key={label} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="text-right font-medium text-foreground">{value}</dd>
              </div>
            ))}
          </dl>
          {invitation.recipientUserId && (
            <Link
              href={`/admin/users/${invitation.recipientUserId}`}
              className={cn(
                "flex items-center justify-center gap-1.5 rounded-xl border border-border bg-card px-4 py-2.5 text-sm font-semibold text-foreground hover:bg-muted",
                FOCUS_CARD
              )}
            >
              <UserRound className="size-3.5" /> View Recipient
            </Link>
          )}
          <p className="text-xs text-muted-foreground">
            Invitation emails and links are managed by Clerk. Invitation links are never shown here.
          </p>
        </div>
        {(canResend(invitation) || canRevoke(invitation)) && (
          <div className="flex items-center gap-3 border-t border-border px-5 py-4">
            {canResend(invitation) && (
              <button
                type="button"
                onClick={onResend}
                className={cn(
                  "flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground shadow-sm hover:opacity-90",
                  FOCUS_CARD
                )}
              >
                <Send className="size-3.5" /> Resend
              </button>
            )}
            {canRevoke(invitation) && (
              <button
                type="button"
                onClick={onRevoke}
                className={cn(
                  "flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-2.5 text-sm font-semibold text-destructive hover:bg-destructive/15",
                  FOCUS_CARD
                )}
              >
                <ShieldX className="size-3.5" /> Revoke
              </button>
            )}
          </div>
        )}
      </aside>
    </div>
  );
}

/* ------------------------------ Send dialog ------------------------------- */

function SendInvitationDialog({ onClose, onSent }: { onClose: () => void; onSent: (email: string) => void }) {
  const [email, setEmail] = useState("");
  const [fullName, setFullName] = useState("");
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; userId?: string } | null>(null);
  const emailError = touched && !isValidEmail(email.trim()) ? "Enter a valid email address." : null;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  const submit = async () => {
    setTouched(true);
    if (!isValidEmail(email.trim())) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/invitations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim(), fullName: fullName.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError({ text: data?.error || "Unable to send the invitation.", userId: data?.existingId ?? undefined });
        return;
      }
      onSent(email.trim());
    } catch {
      setError({ text: "Network error. Please try again." });
    } finally {
      setBusy(false);
    }
  };

  const field = (invalid?: boolean) =>
    cn(
      "w-full rounded-xl border bg-card px-3.5 py-2.5 text-sm text-foreground placeholder:text-muted-foreground",
      FOCUS_CARD,
      invalid ? "border-destructive" : "border-border"
    );

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/50" onClick={busy ? undefined : onClose} aria-hidden="true" />
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="send-invitation-title"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
        className="relative w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-2xl"
      >
        <div className="flex size-11 items-center justify-center rounded-full bg-primary/10 text-primary">
          <MailPlus className="size-5" />
        </div>
        <h3 id="send-invitation-title" className="mt-4 text-base font-bold text-foreground">
          Send Invitation
        </h3>
        <p className="mt-1.5 text-sm text-muted-foreground">
          Clerk emails a sign-up link valid for {INVITATION_EXPIRY_DAYS} days. The user joins as an individual Candidate and sets
          up their own sign-in; no password is sent.
        </p>
        <div className="mt-5 flex flex-col gap-4">
          <label className="flex flex-col gap-1.5 text-sm font-medium text-foreground">
            Email
            <input
              type="email"
              value={email}
              autoFocus
              onChange={(e) => setEmail(e.target.value)}
              onBlur={() => setTouched(true)}
              placeholder="jordan.avery@example.com"
              aria-invalid={Boolean(emailError)}
              className={field(Boolean(emailError))}
            />
            {emailError && <span className="text-xs font-medium text-destructive">{emailError}</span>}
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-medium text-foreground">
            Full Name <span className="-mt-1 text-xs font-normal text-muted-foreground">Optional</span>
            <input
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Jordan Avery"
              className={field()}
            />
          </label>
          {error && (
            <p className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive">
              {error.text}
              {error.userId && (
                <>
                  {" "}
                  <Link href={`/admin/users/${error.userId}`} className="underline underline-offset-2">
                    View user
                  </Link>
                </>
              )}
            </p>
          )}
        </div>
        <div className="mt-6 flex justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className={cn(
              "rounded-xl border border-border bg-card px-4 py-2 text-sm font-semibold text-foreground hover:bg-muted disabled:opacity-50",
              FOCUS_CARD
            )}
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy}
            className={cn(
              "flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground shadow-sm hover:opacity-90 disabled:opacity-60",
              FOCUS_CARD
            )}
          >
            {busy ? <LoaderCircle className="size-4 animate-spin" /> : <Send className="size-3.5" />} Send Invitation
          </button>
        </div>
      </form>
    </div>
  );
}

/* --------------------------------- Screen --------------------------------- */

type Confirm =
  | { type: "resend"; items: AdminInvitationRow[] }
  | { type: "revoke"; items: AdminInvitationRow[] };

type Toast = { tone: "success" | "error"; text: string };

export default function InvitationManagement() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [invitations, setInvitations] = useState<AdminInvitationRow[]>([]);
  const [tab, setTab] = useState<AdminInvitationStatus>("Pending");
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [details, setDetails] = useState<AdminInvitationRow | null>(null);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [sendOpen, setSendOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/invitations", { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) {
        router.replace("/admin/login");
        return;
      }
      if (!res.ok) throw new Error(data?.error || "Unable to load invitations.");
      setInvitations(data.invitations ?? []);
      setSelected(new Set());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to load invitations.");
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    // Initial data load (client-side so the loading and error states apply).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  const counts = useMemo(() => {
    const c: Record<AdminInvitationStatus, number> = { Pending: 0, Accepted: 0, Expired: 0, Revoked: 0 };
    invitations.forEach((i) => {
      c[i.status] += 1;
    });
    return c;
  }, [invitations]);

  const rows = useMemo(() => invitations.filter((i) => i.status === tab), [invitations, tab]);
  const selectable = tab === "Pending" || tab === "Expired";
  const selectableRows = rows.filter(canResend);
  const allSelected = selectableRows.length > 0 && selectableRows.every((i) => selected.has(i.id));
  const selectedRows = rows.filter((i) => selected.has(i.id));

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const toggleAll = () =>
    setSelected(() => (allSelected ? new Set() : new Set(selectableRows.map((i) => i.id))));

  const run = async (kind: "resend" | "revoke", items: AdminInvitationRow[]) => {
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/invitations/${kind}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: items.map((i) => i.id) }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) {
        router.replace("/admin/login");
        return;
      }
      if (!res.ok && !data.failed) throw new Error(data?.error || "Request failed.");
      const ok: number = data.succeeded ?? 0;
      const failed: { error: string }[] = data.failed ?? [];
      const verb = kind === "resend" ? "Resent" : "Revoked";
      if (failed.length === 0) {
        setToast({
          tone: "success",
          text: items.length === 1 ? `Invitation ${kind === "resend" ? "resent" : "revoked"}.` : `${verb} ${ok} invitations.`,
        });
      } else {
        setToast({
          tone: "error",
          text: ok > 0 ? `${verb} ${ok}; ${failed.length} failed: ${failed[0].error}` : failed[0].error,
        });
      }
      await load();
    } catch (e) {
      setToast({ tone: "error", text: e instanceof Error ? e.message : "Request failed." });
    } finally {
      setBusy(false);
      setConfirm(null);
    }
  };

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Invitation Management</h1>
          <p className="mt-1 text-sm text-muted-foreground">Track and manage every invitation sent to new users.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/admin/users/import"
            className={cn(
              "flex items-center gap-2 rounded-xl border border-border bg-card px-4 py-2.5 text-sm font-semibold text-foreground shadow-xs hover:bg-muted",
              FOCUS
            )}
          >
            <Upload className="size-4" /> Bulk Import
          </Link>
          <button
            type="button"
            onClick={() => setSendOpen(true)}
            className={cn(
              "flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground shadow-sm transition-opacity hover:opacity-90",
              FOCUS
            )}
          >
            <MailPlus className="size-4" /> Send Invitation
          </button>
        </div>
      </div>

      {toast && (
        <div
          role="status"
          className={cn(
            "flex items-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-medium",
            toast.tone === "success"
              ? "border-success/30 bg-success/10 text-success"
              : "border-destructive/30 bg-destructive/10 text-destructive"
          )}
        >
          {toast.tone === "success" ? <CircleCheck className="size-4 shrink-0" /> : <CircleX className="size-4 shrink-0" />}
          {toast.text}
        </div>
      )}

      <div role="tablist" aria-label="Invitation status" className="flex gap-1 overflow-x-auto border-b border-border">
        {TABS.map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={tab === t}
            onClick={() => {
              setTab(t);
              setSelected(new Set());
            }}
            className={cn(
              "flex shrink-0 items-center gap-2 whitespace-nowrap border-b-2 px-3.5 py-2.5 text-sm font-semibold transition-colors",
              FOCUS,
              tab === t ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground"
            )}
          >
            {t}
            <span
              className={cn(
                "rounded-full px-1.5 py-0.5 text-[11px] font-bold",
                tab === t ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground"
              )}
            >
              {loading ? "…" : counts[t]}
            </span>
          </button>
        ))}
      </div>

      {selectable && selected.size > 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-primary/30 bg-primary/5 px-4 py-3">
          <span className="text-sm font-semibold text-foreground">{selected.size} selected</span>
          <div className="ml-auto flex items-center gap-2">
            <button
              type="button"
              onClick={() => setConfirm({ type: "resend", items: selectedRows })}
              className={cn(
                "flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground shadow-sm hover:opacity-90",
                FOCUS
              )}
            >
              <Send className="size-3.5" /> Bulk Resend
            </button>
            {tab === "Pending" && (
              <button
                type="button"
                onClick={() => setConfirm({ type: "revoke", items: selectedRows })}
                className={cn(
                  "flex items-center gap-1.5 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-1.5 text-xs font-semibold text-destructive hover:bg-destructive/15",
                  FOCUS
                )}
              >
                <ShieldX className="size-3.5" /> Revoke
              </button>
            )}
            <button
              type="button"
              onClick={() => setSelected(new Set())}
              aria-label="Clear selection"
              className={cn("flex size-7 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted", FOCUS)}
            >
              <X className="size-4" />
            </button>
          </div>
        </div>
      )}

      <div className="rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6">
        {loading ? (
          <div className="flex flex-col gap-2" aria-busy="true" aria-label="Loading invitations">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="flex animate-pulse items-center gap-4 py-3">
                <div className="h-3 w-48 rounded bg-muted" />
                <div className="h-3 w-24 rounded bg-muted" />
                <div className="h-3 w-20 rounded bg-muted" />
                <div className="ml-auto h-3 w-16 rounded bg-muted" />
              </div>
            ))}
          </div>
        ) : error ? (
          <div className="flex flex-col items-center gap-3 px-6 py-16 text-center">
            <span className="flex size-12 items-center justify-center rounded-full bg-destructive/10 text-destructive">
              <CircleX className="size-5" />
            </span>
            <p className="text-sm font-semibold text-foreground">Couldn&apos;t load invitations</p>
            <p className="text-sm text-muted-foreground">{error}</p>
            <button
              type="button"
              onClick={load}
              className={cn(
                "flex items-center gap-1.5 rounded-xl border border-border bg-card px-4 py-2 text-sm font-semibold text-foreground hover:bg-muted",
                FOCUS_CARD
              )}
            >
              <RefreshCw className="size-3.5" /> Try again
            </button>
          </div>
        ) : rows.length === 0 ? (
          <div className="flex flex-col items-center gap-3 px-6 py-16 text-center">
            <span className="flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
              <UserRoundX className="size-5" />
            </span>
            <p className="text-sm font-semibold text-foreground">No {tab.toLowerCase()} invitations</p>
            <p className="text-sm text-muted-foreground">Invitations will show up here once they reach this state.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[980px] text-left text-sm">
              <thead>
                <tr className="border-b border-border text-xs font-medium text-muted-foreground">
                  {selectable && (
                    <th className="w-10 py-3 pl-1">
                      <input
                        type="checkbox"
                        checked={allSelected}
                        disabled={selectableRows.length === 0}
                        onChange={toggleAll}
                        aria-label="Select all invitations"
                        className="size-4 rounded border-border accent-[var(--primary)]"
                      />
                    </th>
                  )}
                  <th className="py-3 pr-3">Recipient</th>
                  <th className="py-3 pr-3">Role</th>
                  <th className="py-3 pr-3">Organization</th>
                  <th className="whitespace-nowrap py-3 pr-3">Sent</th>
                  <th className="whitespace-nowrap py-3 pr-3">Expires</th>
                  <th className="py-3 pr-3">Status</th>
                  <th className="whitespace-nowrap py-3 pr-3">Invited By</th>
                  <th className="py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.map((i) => (
                  <tr key={i.id} className={selected.has(i.id) ? "bg-primary/5" : undefined}>
                    {selectable && (
                      <td className="py-2.5 pl-1">
                        <input
                          type="checkbox"
                          checked={selected.has(i.id)}
                          disabled={!canResend(i)}
                          title={canResend(i) ? undefined : "This email already has an account"}
                          onChange={() => toggle(i.id)}
                          aria-label={`Select ${i.email}`}
                          className="size-4 rounded border-border accent-[var(--primary)]"
                        />
                      </td>
                    )}
                    <td className="max-w-[280px] py-2.5 pr-3">
                      <span className="flex items-center gap-2">
                        <Mail className="size-3.5 shrink-0 text-muted-foreground" />
                        <span className="min-w-0">
                          {i.recipientName && <span className="block truncate font-medium text-foreground">{i.recipientName}</span>}
                          <span className={cn("block truncate", i.recipientName ? "text-xs text-muted-foreground" : "font-medium text-foreground")}>
                            {i.email}
                          </span>
                        </span>
                      </span>
                    </td>
                    <td className="py-2.5 pr-3 text-foreground/80">{i.role ?? "—"}</td>
                    <td className="py-2.5 pr-3 text-foreground/80">—</td>
                    <td className="whitespace-nowrap py-2.5 pr-3 text-muted-foreground">{formatDate(i.invitedAt)}</td>
                    <td className="whitespace-nowrap py-2.5 pr-3 text-muted-foreground">
                      {i.expiresAt ? formatDate(i.expiresAt) : "—"}
                    </td>
                    <td className="py-2.5 pr-3">
                      <InvitationBadge status={i.status} />
                    </td>
                    <td className="whitespace-nowrap py-2.5 pr-3 text-foreground/80">{i.invitedBy ?? "—"}</td>
                    <td className="py-2.5">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setDetails(i)}
                          title="View Details"
                          aria-label={`View details for ${i.email}`}
                          className={cn(
                            "flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground",
                            FOCUS_CARD
                          )}
                        >
                          <Eye className="size-4" />
                        </button>
                        {i.recipientUserId && (
                          <Link
                            href={`/admin/users/${i.recipientUserId}`}
                            title="View Recipient"
                            aria-label={`View user ${i.email}`}
                            className={cn(
                              "flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground",
                              FOCUS_CARD
                            )}
                          >
                            <UserRound className="size-4" />
                          </Link>
                        )}
                        {canResend(i) && (
                          <button
                            type="button"
                            onClick={() => setConfirm({ type: "resend", items: [i] })}
                            title="Resend"
                            aria-label={`Resend invitation to ${i.email}`}
                            className={cn(
                              "flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground",
                              FOCUS_CARD
                            )}
                          >
                            <Send className="size-4" />
                          </button>
                        )}
                        {canRevoke(i) && (
                          <button
                            type="button"
                            onClick={() => setConfirm({ type: "revoke", items: [i] })}
                            title="Revoke"
                            aria-label={`Revoke invitation to ${i.email}`}
                            className={cn("flex size-8 items-center justify-center rounded-lg text-destructive hover:bg-destructive/10", FOCUS_CARD)}
                          >
                            <ShieldX className="size-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <p className="text-xs text-muted-foreground">
        Statuses come from Clerk. Resending revokes the current link and sends a new one valid for {INVITATION_EXPIRY_DAYS} days.
        Invitations created outside the admin panel show &quot;—&quot; for details Clerk doesn&apos;t keep.
      </p>

      {details && (
        <DetailsDrawer
          invitation={details}
          onClose={() => setDetails(null)}
          onResend={() => {
            setConfirm({ type: "resend", items: [details] });
            setDetails(null);
          }}
          onRevoke={() => {
            setConfirm({ type: "revoke", items: [details] });
            setDetails(null);
          }}
        />
      )}

      {confirm?.type === "revoke" && (
        <ConfirmDialog
          title={confirm.items.length === 1 ? "Revoke this invitation?" : `Revoke ${confirm.items.length} invitations?`}
          description={
            confirm.items.length === 1 ? (
              <span>
                The invitation sent to <span className="font-medium text-foreground">{confirm.items[0].email}</span> will no
                longer be valid.
              </span>
            ) : (
              "These invitations will no longer be valid."
            )
          }
          tone="destructive"
          confirmLabel={confirm.items.length === 1 ? "Revoke invitation" : "Revoke invitations"}
          busy={busy}
          onCancel={() => setConfirm(null)}
          onConfirm={() => run("revoke", confirm.items)}
        />
      )}
      {confirm?.type === "resend" && (
        <ConfirmDialog
          title={confirm.items.length === 1 ? "Resend this invitation?" : `Resend ${confirm.items.length} invitations?`}
          description={
            confirm.items.length === 1 ? (
              <span>
                A new invitation email is sent to <span className="font-medium text-foreground">{confirm.items[0].email}</span>.
                The previous link stops working.
              </span>
            ) : (
              "A new invitation email is sent to each recipient. Previous links stop working."
            )
          }
          confirmLabel={confirm.items.length === 1 ? "Resend invitation" : "Resend invitations"}
          busy={busy}
          onCancel={() => setConfirm(null)}
          onConfirm={() => run("resend", confirm.items)}
        />
      )}
      {sendOpen && (
        <SendInvitationDialog
          onClose={() => setSendOpen(false)}
          onSent={(email) => {
            setSendOpen(false);
            setTab("Pending");
            setToast({ tone: "success", text: `Invitation sent to ${email}.` });
            void load();
          }}
        />
      )}
    </div>
  );
}
