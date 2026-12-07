"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowRightLeft,
  Building2,
  CircleCheck,
  CircleX,
  History,
  LoaderCircle,
  Mail,
  Minus,
  RefreshCw,
  Search,
  Settings2,
  TriangleAlert,
  UserPlus,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import ConfirmDialog from "../ConfirmDialog";
import { StatusBadge } from "../dashboard/OperationalSections";
import { formatDate, formatDateTime } from "../../_lib/format";
import { postJson, useOrgStructure } from "./OrganizationDetails";

// Enterprise Seat Allocation - approved MagicPath design "nice-river-3338".
// The design allocates anonymous seat pools per department; VivaLoops seats
// are assigned to individual members (authoritative records), so the actions
// work per member while keeping the design's layout: summary tiles, action
// row, utilization donut, department-wise allocation and history.

const FOCUS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";
const PAGE = 10;

type SeatSummary = {
  capacity: number | null;
  assigned: number;
  reserved: number;
  available: number | null;
  utilization: number | null;
  status: string;
};
type SeatOrg = { _id: string; name: string; code: string; status: string } & SeatSummary;
type SeatMember = {
  memberId: string;
  userId: string;
  name: string;
  email: string;
  departmentId: string | null;
  departmentName: string | null;
  teamName: string | null;
  hasSeat: boolean;
  seatAssignedAt: number | null;
  seatAssignedBy: string | null;
};
type Reservation = {
  _id: string;
  email: string;
  fullName: string | null;
  departmentName: string | null;
  invitationAccepted: boolean;
  createdBy: string;
  createdAt: number;
};
type HistoryRow = {
  _id: string;
  action: string;
  subject: string | null;
  fromLabel: string | null;
  toLabel: string | null;
  detail: string | null;
  performedBy: string;
  createdAt: number;
};
type Overview = {
  organization: { _id: string; name: string; code: string; status: string; seatCapacityUpdatedAt: number | null; seatCapacityUpdatedBy: string | null };
  summary: SeatSummary;
  members: SeatMember[];
  reservations: Reservation[];
  departmentSeats: { department: string; seats: number }[];
  history: HistoryRow[];
  reconciled: boolean;
};
type Toast = { tone: "success" | "error"; text: string };
type ModalKind = "assign" | "reassign" | "release" | "reserve" | "capacity" | null;
type Pending =
  | { kind: "assign"; members: SeatMember[] }
  | { kind: "reassign"; from: SeatMember; to: SeatMember }
  | { kind: "release"; members: SeatMember[] }
  | { kind: "capacity"; capacity: number | null }
  | { kind: "releaseReservation"; reservation: Reservation };

const SEAT_STATUS_TONE: Record<string, "success" | "warning" | "destructive" | "neutral"> = {
  Available: "success",
  "Near capacity": "warning",
  Full: "warning",
  "Over capacity": "destructive",
  "Not configured": "neutral",
};

const control = cn("w-full rounded-xl border border-border bg-card px-3.5 py-2.5 text-sm text-foreground", FOCUS);
const btnOutline = cn("flex items-center gap-2 rounded-xl border border-border bg-card px-4 py-2.5 text-sm font-semibold text-foreground hover:bg-muted disabled:opacity-50", FOCUS);
const btnPrimary = cn("flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground shadow-sm hover:opacity-90 disabled:opacity-50", FOCUS);

function Donut({ assigned, reserved, available }: { assigned: number; reserved: number; available: number }) {
  const total = assigned + reserved + available || 1;
  const r = 52;
  const c = 2 * Math.PI * r;
  const parts = [
    { value: assigned, color: "var(--primary)" },
    { value: reserved, color: "var(--warning)" },
    { value: available, color: "var(--muted)" },
  ];
  let offset = 0;
  return (
    <svg viewBox="0 0 140 140" className="size-36" role="img" aria-label={`${Math.round((assigned / total) * 100)}% of seats utilized`}>
      <g transform="translate(70,70) rotate(-90)">
        {parts.map((p, i) => {
          const len = (p.value / total) * c;
          const el = <circle key={i} r={r} fill="none" stroke={p.color} strokeWidth={18} strokeDasharray={`${len} ${c - len}`} strokeDashoffset={-offset} />;
          offset += len;
          return el;
        })}
      </g>
      <text x="70" y="65" textAnchor="middle" className="fill-foreground text-[22px] font-bold">
        {Math.round((assigned / total) * 100)}%
      </text>
      <text x="70" y="84" textAnchor="middle" className="fill-muted-foreground text-[10px]">
        utilized
      </text>
    </svg>
  );
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/40 p-4">
      <div className="absolute inset-0" onClick={onClose} aria-hidden="true" />
      <div role="dialog" aria-modal="true" aria-label={title} className="relative flex max-h-[85vh] w-full max-w-md flex-col rounded-2xl border border-border bg-card p-6 shadow-2xl">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-base font-bold text-foreground">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className={cn("flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted", FOCUS)}>
            <X className="size-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function ModalActions({ onCancel, onSubmit, label, tone = "primary" }: { onCancel: () => void; onSubmit: () => void; label: string; tone?: "primary" | "destructive" }) {
  return (
    <div className="mt-4 flex items-center justify-end gap-3">
      <button type="button" onClick={onCancel} className={cn("rounded-xl border border-border bg-card px-4 py-2.5 text-sm font-semibold text-foreground hover:bg-muted", FOCUS)}>
        Cancel
      </button>
      <button
        type="button"
        onClick={onSubmit}
        className={cn(
          "rounded-xl px-4 py-2.5 text-sm font-semibold shadow-sm hover:opacity-90",
          FOCUS,
          tone === "destructive" ? "border border-destructive/40 bg-destructive/10 text-destructive hover:bg-destructive/15" : "bg-primary text-primary-foreground"
        )}
      >
        {label}
      </button>
    </div>
  );
}

function MemberPicker({ members, picked, setPicked, emptyText }: { members: SeatMember[]; picked: Set<string>; setPicked: (s: Set<string>) => void; emptyText: string }) {
  const [q, setQ] = useState("");
  const list = members.filter((m) => !q.trim() || `${m.name} ${m.email} ${m.departmentName ?? ""}`.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <>
      <label className="relative flex items-center">
        <Search className="pointer-events-none absolute left-3 size-4 text-muted-foreground" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search members…" aria-label="Search members" className={cn(control, "py-2 pl-9")} />
      </label>
      <div className="mt-3 min-h-[7rem] flex-1 overflow-y-auto rounded-xl border border-border">
        {list.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">{emptyText}</p>
        ) : (
          <ul className="divide-y divide-border">
            {list.map((m) => (
              <li key={m.memberId}>
                <label className="flex cursor-pointer items-center gap-3 px-3 py-2 hover:bg-muted/50">
                  <input
                    type="checkbox"
                    checked={picked.has(m.memberId)}
                    onChange={() => {
                      const n = new Set(picked);
                      if (n.has(m.memberId)) n.delete(m.memberId);
                      else n.add(m.memberId);
                      setPicked(n);
                    }}
                    className="size-4 accent-[var(--primary)]"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-foreground">{m.name || m.email}</span>
                    <span className="block truncate text-xs text-muted-foreground">{m.email}{m.departmentName ? ` · ${m.departmentName}` : ""}</span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}

export default function SeatAllocation() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [orgs, setOrgs] = useState<SeatOrg[] | null>(null);
  const [orgError, setOrgError] = useState<string | null>(null);
  const [orgId, setOrgId] = useState<string | null>(searchParams.get("org"));
  const [data, setData] = useState<Overview | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const [modal, setModal] = useState<ModalKind>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState(false);
  // Modal form state
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  const [fromId, setFromId] = useState("");
  const [toId, setToId] = useState("");
  const [capacityInput, setCapacityInput] = useState("");
  const [invite, setInvite] = useState({ email: "", fullName: "", departmentId: "", teamId: "" });
  const [formError, setFormError] = useState<string | null>(null);
  // Members table
  const [q, setQ] = useState("");
  const [seatFilter, setSeatFilter] = useState("");
  const [deptFilter, setDeptFilter] = useState("");
  const [page, setPage] = useState(1);
  const structure = useOrgStructure(modal === "reserve" ? orgId : null);

  const loadOrgs = useCallback(async () => {
    setOrgError(null);
    try {
      const res = await fetch("/api/admin/organizations/seats", { cache: "no-store" });
      const d = await res.json().catch(() => ({}));
      if (res.status === 401) {
        router.replace("/admin/login");
        return;
      }
      if (!res.ok) throw new Error(d?.error || "Unable to load organizations.");
      const list: SeatOrg[] = d.organizations ?? [];
      setOrgs(list);
      setOrgId((cur) => (cur && list.some((o) => o._id === cur) ? cur : (list.find((o) => o.status !== "Archived")?._id ?? list[0]?._id ?? null)));
    } catch (e) {
      setOrgError(e instanceof Error ? e.message : "Unable to load organizations.");
    }
  }, [router]);

  const load = useCallback(async (id: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/organizations/${encodeURIComponent(id)}/seats`, { cache: "no-store" });
      const d = await res.json().catch(() => ({}));
      if (res.status === 401) {
        router.replace("/admin/login");
        return;
      }
      if (!res.ok) throw new Error(d?.error || "Unable to load seat allocation.");
      setData(d);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to load seat allocation.");
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadOrgs();
  }, [loadOrgs]);

  useEffect(() => {
    if (!orgId) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load(orgId);
  }, [orgId, load]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  const s = data?.summary;
  const org = data?.organization;
  const configured = s?.capacity !== null && s?.capacity !== undefined;
  const archived = org?.status === "Archived";
  const suspended = org?.status === "Suspended";
  const canAddSeats = Boolean(configured && !archived && !suspended);
  const members = useMemo(() => data?.members ?? [], [data]);
  const seated = members.filter((m) => m.hasSeat);
  const unseated = members.filter((m) => !m.hasSeat);
  const available = s?.available ?? 0;

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    return members.filter((m) => {
      if (term && !`${m.name} ${m.email}`.toLowerCase().includes(term)) return false;
      if (seatFilter === "seat" && !m.hasSeat) return false;
      if (seatFilter === "none" && m.hasSeat) return false;
      if (deptFilter === "none" ? m.departmentId : deptFilter && m.departmentId !== deptFilter) return false;
      return true;
    });
  }, [members, q, seatFilter, deptFilter]);
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE));
  const current = Math.min(page, pageCount);
  const rows = filtered.slice((current - 1) * PAGE, current * PAGE);
  const departments = useMemo(() => {
    const map = new Map<string, string>();
    members.forEach((m) => m.departmentId && m.departmentName && map.set(m.departmentId, m.departmentName));
    return [...map.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [members]);
  const maxDept = Math.max(1, ...(data?.departmentSeats ?? []).map((d) => d.seats));

  const openModal = (m: ModalKind) => {
    setFormError(null);
    setPicked(new Set());
    setFromId("");
    setToId("");
    setCapacityInput(s?.capacity !== null && s?.capacity !== undefined ? String(s.capacity) : "");
    setInvite({ email: "", fullName: "", departmentId: "", teamId: "" });
    setModal(m);
  };

  const submitModal = () => {
    setFormError(null);
    if (modal === "assign") {
      const list = unseated.filter((m) => picked.has(m.memberId));
      if (list.length === 0) return setFormError("Select at least one member.");
      if (list.length > available) return setFormError(`Only ${available} seat${available === 1 ? " is" : "s are"} available.`);
      setPending({ kind: "assign", members: list });
    } else if (modal === "release") {
      const list = seated.filter((m) => picked.has(m.memberId));
      if (list.length === 0) return setFormError("Select at least one seat holder.");
      setPending({ kind: "release", members: list });
    } else if (modal === "reassign") {
      const from = seated.find((m) => m.memberId === fromId);
      const to = unseated.find((m) => m.memberId === toId);
      if (!from || !to) return setFormError("Choose the current seat holder and the member receiving the seat.");
      setPending({ kind: "reassign", from, to });
    } else if (modal === "capacity") {
      const raw = capacityInput.trim();
      const committed = (s?.assigned ?? 0) + (s?.reserved ?? 0);
      if (raw === "") {
        if (committed > 0) return setFormError("Release all assigned and reserved seats before clearing the capacity.");
        setPending({ kind: "capacity", capacity: null });
      } else {
        const n = Number(raw);
        if (!Number.isInteger(n) || n < 0) return setFormError("Enter a whole number of seats.");
        if (n < committed) return setFormError(`Capacity can't be lower than the ${committed} seats already assigned or reserved.`);
        setPending({ kind: "capacity", capacity: n });
      }
    } else if (modal === "reserve") {
      void reserve();
      return;
    }
    setModal(null);
  };

  const reserve = async () => {
    const email = invite.email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return setFormError("Enter a valid email address.");
    if (!orgId) return;
    setBusy(true);
    try {
      const d = await postJson(`/api/admin/organizations/${orgId}/seats`, { action: "reserve", ...invite, email });
      setModal(null);
      setToast({
        tone: "success",
        text: d.reusedInvitation
          ? `Seat reserved for ${email} using their existing pending invitation.`
          : `Invitation sent and seat reserved for ${email}.`,
      });
      await refresh();
    } catch (e) {
      setFormError(e instanceof Error ? e.message : "Unable to reserve a seat.");
    } finally {
      setBusy(false);
    }
  };

  const refresh = async () => {
    if (orgId) await load(orgId);
    void loadOrgs();
  };

  const runPending = async () => {
    if (!pending || !orgId) return;
    setBusy(true);
    const url = `/api/admin/organizations/${orgId}/seats`;
    try {
      if (pending.kind === "assign") {
        const d = await postJson(url, { action: "assign", memberIds: pending.members.map((m) => m.memberId) });
        setToast({ tone: "success", text: `Assigned ${d.assigned} seat${d.assigned === 1 ? "" : "s"}.${d.alreadySeated?.length ? ` ${d.alreadySeated.length} already had a seat.` : ""}` });
      } else if (pending.kind === "release") {
        const d = await postJson(url, { action: "release", memberIds: pending.members.map((m) => m.memberId) });
        setToast({ tone: "success", text: `Released ${d.released} seat${d.released === 1 ? "" : "s"}.` });
      } else if (pending.kind === "reassign") {
        await postJson(url, { action: "reassign", fromMemberId: pending.from.memberId, toMemberId: pending.to.memberId });
        setToast({ tone: "success", text: `Seat reassigned from ${pending.from.name || pending.from.email} to ${pending.to.name || pending.to.email}.` });
      } else if (pending.kind === "capacity") {
        await postJson(url, { action: "setCapacity", capacity: pending.capacity });
        setToast({ tone: "success", text: pending.capacity === null ? "Seat capacity cleared." : `Seat capacity set to ${pending.capacity}.` });
      } else if (pending.kind === "releaseReservation") {
        await postJson(url, { action: "releaseReservation", reservationId: pending.reservation._id });
        setToast({ tone: "success", text: `Reservation for ${pending.reservation.email} released.` });
      }
      await refresh();
    } catch (e) {
      setToast({ tone: "error", text: e instanceof Error ? e.message : "The seat change couldn't be completed." });
      await refresh();
    } finally {
      setBusy(false);
      setPending(null);
    }
  };

  const tiles = [
    { label: "Seat Capacity", value: configured ? s!.capacity : "Not configured" },
    { label: "Assigned", value: s?.assigned ?? "…" },
    { label: "Reserved (Invitations)", value: s?.reserved ?? "…" },
    { label: "Available", value: configured ? Math.max(0, available) : "—" },
  ];
  const teams = structure.departments?.find((d) => d._id === invite.departmentId)?.teams ?? [];

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Seat Allocation</h1>
          <p className="mt-1 text-sm text-muted-foreground">Manage enterprise license seats across departments.</p>
        </div>
        {orgs && orgs.length > 0 && (
          <label className="flex items-center gap-2 text-sm">
            <Building2 className="size-4 text-muted-foreground" />
            <select
              value={orgId ?? ""}
              onChange={(e) => {
                setOrgId(e.target.value);
                setData(null);
                setPage(1);
                router.replace(`/admin/organizations/seats?org=${encodeURIComponent(e.target.value)}`);
              }}
              aria-label="Organization"
              className={cn("rounded-xl border border-border bg-card px-3.5 py-2.5 text-sm font-medium text-foreground", FOCUS)}
            >
              {orgs.map((o) => (
                <option key={o._id} value={o._id}>
                  {o.name}{o.status === "Archived" ? " (Archived)" : ""}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {toast && (
        <div role="status" className={cn("flex items-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-medium", toast.tone === "success" ? "border-success/30 bg-success/10 text-success" : "border-destructive/30 bg-destructive/10 text-destructive")}>
          {toast.tone === "success" ? <CircleCheck className="size-4 shrink-0" /> : <CircleX className="size-4 shrink-0" />}
          {toast.text}
        </div>
      )}

      {orgError ? (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-border bg-card px-6 py-16 text-center shadow-sm">
          <p className="text-sm text-destructive">{orgError}</p>
          <button type="button" onClick={loadOrgs} className={btnOutline}><RefreshCw className="size-3.5" /> Try again</button>
        </div>
      ) : orgs === null || (orgId && !data && loading) ? (
        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">{Array.from({ length: 4 }).map((_, i) => <div key={i} className="h-20 animate-pulse rounded-2xl bg-muted/60" />)}</div>
          <div className="h-64 animate-pulse rounded-2xl bg-muted/60" />
        </div>
      ) : orgs.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-border bg-card px-6 py-16 text-center shadow-sm">
          <span className="flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground"><Building2 className="size-5" /></span>
          <p className="text-sm font-semibold text-foreground">No organizations yet</p>
          <p className="text-sm text-muted-foreground">Seats are allocated per organization. <Link href="/admin/organizations/new" className="font-semibold text-primary hover:underline">Create an organization</Link> first.</p>
        </div>
      ) : error ? (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-border bg-card px-6 py-16 text-center shadow-sm">
          <p className="text-sm text-destructive">{error}</p>
          <button type="button" onClick={() => orgId && load(orgId)} className={btnOutline}><RefreshCw className="size-3.5" /> Try again</button>
        </div>
      ) : data && s && org ? (
        <>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <Link href={`/admin/organizations/${org._id}`} className="font-semibold text-foreground hover:text-primary hover:underline">{org.name}</Link>
            <span className="text-muted-foreground">· {org.code}</span>
            {org.status !== "Active" && <StatusBadge status={org.status} />}
            <StatusBadge status={s.status} tone={SEAT_STATUS_TONE[s.status] ?? "neutral"} />
            {loading && <LoaderCircle className="size-4 animate-spin text-muted-foreground" />}
          </div>

          {!data.reconciled && (
            <div className="flex items-start gap-2 rounded-xl border border-warning/30 bg-warning/10 px-4 py-2.5 text-xs text-warning-foreground">
              <TriangleAlert className="mt-0.5 size-3.5 shrink-0" /> Invitation statuses couldn&apos;t be refreshed from Clerk; reservations show their last known state.
            </div>
          )}
          {!configured && (
            <div className="flex flex-col gap-3 rounded-xl border border-warning/30 bg-warning/10 px-4 py-3 text-sm sm:flex-row sm:items-center sm:justify-between">
              <span className="flex items-start gap-2 text-warning-foreground">
                <TriangleAlert className="mt-0.5 size-4 shrink-0" />
                Seat capacity is not configured for this organization. No purchased seat limit exists in subscription or contract records, so seats can&apos;t be assigned until an administrator sets the capacity.
              </span>
              {!archived && <button type="button" onClick={() => openModal("capacity")} className={cn(btnOutline, "shrink-0 py-2")}><Settings2 className="size-4" /> Set Capacity</button>}
            </div>
          )}
          {configured && suspended && (
            <p className="rounded-xl border border-warning/30 bg-warning/10 px-4 py-2.5 text-xs text-warning-foreground">This organization is suspended: seats can be released but not assigned or reserved.</p>
          )}
          {archived && (
            <p className="rounded-xl border border-border bg-muted/40 px-4 py-2.5 text-xs text-muted-foreground">This organization is archived. Seat allocation is read-only.</p>
          )}

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {tiles.map((t) => (
              <div key={t.label} className="rounded-2xl border border-border bg-card p-4 text-center shadow-sm">
                <p className={cn("font-bold text-foreground", typeof t.value === "number" ? "text-2xl" : "py-1 text-base text-muted-foreground")}>{t.value}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">{t.label}</p>
              </div>
            ))}
          </div>

          {!archived && (
            <div className="flex flex-wrap gap-3">
              <button type="button" onClick={() => openModal("assign")} disabled={!canAddSeats} title={!configured ? "Set the seat capacity first" : undefined} className={btnPrimary}>
                <UserPlus className="size-4" /> Assign Seats
              </button>
              <button type="button" onClick={() => openModal("reassign")} disabled={suspended || seated.length === 0 || unseated.length === 0} className={btnOutline}>
                <ArrowRightLeft className="size-4" /> Reassign Seat
              </button>
              <button type="button" onClick={() => openModal("release")} disabled={seated.length === 0} className={cn("flex items-center gap-2 rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-2.5 text-sm font-semibold text-destructive hover:bg-destructive/15 disabled:opacity-50", FOCUS)}>
                <Minus className="size-4" /> Release Seats
              </button>
              <button type="button" onClick={() => openModal("reserve")} disabled={!canAddSeats} className={btnOutline}>
                <Mail className="size-4" /> Invite & Reserve Seat
              </button>
              {configured && (
                <button type="button" onClick={() => openModal("capacity")} className={btnOutline}>
                  <Settings2 className="size-4" /> Seat Capacity
                </button>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <div className="flex flex-col items-center justify-center gap-4 rounded-2xl border border-border bg-card p-6 shadow-sm">
              <h3 className="self-start text-sm font-bold text-foreground">Seat Utilization</h3>
              {configured ? (
                <>
                  <Donut assigned={s.assigned} reserved={s.reserved} available={Math.max(0, available)} />
                  <div className="flex w-full flex-wrap justify-center gap-4 text-xs text-muted-foreground">
                    <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-full bg-primary" /> Assigned ({s.assigned})</span>
                    <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-full bg-warning" /> Reserved ({s.reserved})</span>
                    <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-full bg-muted-foreground/40" /> Available ({Math.max(0, available)})</span>
                  </div>
                  {org.seatCapacityUpdatedAt && (
                    <p className="text-[11px] text-muted-foreground">Capacity set by {org.seatCapacityUpdatedBy} · {formatDateTime(org.seatCapacityUpdatedAt)}</p>
                  )}
                </>
              ) : (
                <p className="py-10 text-center text-sm text-muted-foreground">Utilization is shown once seat capacity is configured.<br />{s.assigned} assigned · {s.reserved} reserved</p>
              )}
            </div>
            <div className="rounded-2xl border border-border bg-card p-6 shadow-sm">
              <h3 className="mb-4 text-sm font-bold text-foreground">Department-wise Seat Allocation</h3>
              {data.departmentSeats.length === 0 ? (
                <p className="py-10 text-center text-sm text-muted-foreground">No seats assigned yet.</p>
              ) : (
                <div className="flex flex-col gap-3">
                  {data.departmentSeats.map((d) => (
                    <div key={d.department} className="flex items-center gap-3 text-sm">
                      <span className="w-40 shrink-0 truncate text-foreground/80">{d.department}</span>
                      <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
                        <div className="h-full rounded-full bg-primary" style={{ width: `${(d.seats / maxDept) * 100}%` }} />
                      </div>
                      <span className="w-8 shrink-0 text-right font-semibold text-foreground">{d.seats}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="rounded-2xl border border-border bg-card p-6 shadow-sm">
            <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <h3 className="text-sm font-bold text-foreground">Members & Seat Status ({members.length})</h3>
              <Link href={`/admin/organizations/${org._id}`} className="text-xs font-semibold text-primary hover:underline">Manage members</Link>
            </div>
            <div className="mb-4 flex flex-col gap-3 sm:flex-row">
              <label className="relative flex flex-1 items-center">
                <Search className="pointer-events-none absolute left-3 size-4 text-muted-foreground" />
                <input value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} placeholder="Search members…" aria-label="Search members" className={cn(control, "py-2 pl-9")} />
              </label>
              <select value={seatFilter} onChange={(e) => { setSeatFilter(e.target.value); setPage(1); }} aria-label="Filter by seat status" className={cn(control, "w-auto py-2")}>
                <option value="">All seat statuses</option>
                <option value="seat">Has seat</option>
                <option value="none">No seat</option>
              </select>
              <select value={deptFilter} onChange={(e) => { setDeptFilter(e.target.value); setPage(1); }} aria-label="Filter by department" className={cn(control, "w-auto py-2")}>
                <option value="">All departments</option>
                <option value="none">No department</option>
                {departments.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
              </select>
            </div>
            {rows.length === 0 ? (
              <p className="rounded-xl border border-dashed border-border py-10 text-center text-sm text-muted-foreground">
                {members.length === 0 ? "This organization has no members yet. Add members from the organization's Members tab." : "No members match your filters."}
              </p>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[720px] text-left text-sm">
                    <thead>
                      <tr className="border-b border-border text-xs font-medium text-muted-foreground">
                        <th className="py-2 pr-3">Member</th>
                        <th className="py-2 pr-3">Department</th>
                        <th className="py-2 pr-3">Seat Status</th>
                        <th className="py-2 pr-3">Assigned</th>
                        <th className="py-2 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {rows.map((m) => (
                        <tr key={m.memberId}>
                          <td className="py-2.5 pr-3">
                            <p className="font-medium text-foreground">{m.name || "Unnamed user"}</p>
                            <p className="text-xs text-muted-foreground">{m.email}</p>
                          </td>
                          <td className="py-2.5 pr-3 text-foreground/80">
                            {m.departmentName ?? "—"}
                            {m.teamName && <span className="block text-xs text-muted-foreground">{m.teamName}</span>}
                          </td>
                          <td className="py-2.5 pr-3">
                            <StatusBadge status={m.hasSeat ? "Seat assigned" : "No seat"} tone={m.hasSeat ? "success" : "neutral"} />
                          </td>
                          <td className="whitespace-nowrap py-2.5 pr-3 text-muted-foreground">
                            {m.seatAssignedAt ? <>{formatDate(m.seatAssignedAt)}<span className="block text-xs">by {m.seatAssignedBy}</span></> : "—"}
                          </td>
                          <td className="py-2.5 text-right">
                            {!archived && (m.hasSeat ? (
                              <button type="button" onClick={() => setPending({ kind: "release", members: [m] })} className={cn("rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-1.5 text-xs font-semibold text-destructive hover:bg-destructive/15", FOCUS)}>
                                Release
                              </button>
                            ) : (
                              <button type="button" onClick={() => setPending({ kind: "assign", members: [m] })} disabled={!canAddSeats || available < 1} title={!configured ? "Set the seat capacity first" : available < 1 ? "No seats available" : undefined} className={cn("rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-muted disabled:opacity-50", FOCUS)}>
                                Assign Seat
                              </button>
                            ))}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="mt-4 flex items-center justify-between border-t border-border pt-3 text-xs text-muted-foreground">
                  <span>Showing {(current - 1) * PAGE + 1}–{Math.min(current * PAGE, filtered.length)} of {filtered.length}</span>
                  <div className="flex items-center gap-1.5">
                    <button type="button" disabled={current === 1} onClick={() => setPage(current - 1)} className={cn("rounded-lg border border-border px-3 py-1.5 font-semibold text-foreground hover:bg-muted disabled:opacity-40", FOCUS)}>Previous</button>
                    <span className="px-2">Page {current} of {pageCount}</span>
                    <button type="button" disabled={current === pageCount} onClick={() => setPage(current + 1)} className={cn("rounded-lg border border-border px-3 py-1.5 font-semibold text-foreground hover:bg-muted disabled:opacity-40", FOCUS)}>Next</button>
                  </div>
                </div>
              </>
            )}
          </div>

          <div className="rounded-2xl border border-border bg-card p-6 shadow-sm">
            <h3 className="mb-1 text-sm font-bold text-foreground">Pending Invitation Reservations ({data.reservations.length})</h3>
            <p className="mb-4 text-xs text-muted-foreground">Seats held for invitees until their invitation is accepted, expires or is revoked. Statuses come from Invitation Management.</p>
            {data.reservations.length === 0 ? (
              <p className="rounded-xl border border-dashed border-border py-8 text-center text-sm text-muted-foreground">No pending reservations.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-border text-xs font-medium text-muted-foreground">
                      <th className="py-2 pr-3">Invitee</th>
                      <th className="py-2 pr-3">Department</th>
                      <th className="py-2 pr-3">State</th>
                      <th className="py-2 pr-3">Reserved</th>
                      <th className="py-2 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {data.reservations.map((r) => (
                      <tr key={r._id}>
                        <td className="py-2.5 pr-3">
                          <p className="font-medium text-foreground">{r.fullName || r.email}</p>
                          {r.fullName && <p className="text-xs text-muted-foreground">{r.email}</p>}
                        </td>
                        <td className="py-2.5 pr-3 text-foreground/80">{r.departmentName ?? "—"}</td>
                        <td className="py-2.5 pr-3">
                          <StatusBadge status={r.invitationAccepted ? "Accepted · awaiting sign-in" : "Invitation pending"} tone={r.invitationAccepted ? "success" : "warning"} />
                        </td>
                        <td className="whitespace-nowrap py-2.5 pr-3 text-muted-foreground">{formatDate(r.createdAt)}<span className="block text-xs">by {r.createdBy}</span></td>
                        <td className="py-2.5 text-right">
                          {!archived && (
                            <button type="button" onClick={() => setPending({ kind: "releaseReservation", reservation: r })} className={cn("rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-muted", FOCUS)}>
                              Release
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-border bg-card p-6 shadow-sm">
            <h3 className="mb-4 flex items-center gap-1.5 text-sm font-bold text-foreground"><History className="size-4" /> Seat Assignment History</h3>
            {data.history.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">No seat changes recorded yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-border text-xs font-medium text-muted-foreground">
                      <th className="py-2 pr-3">Date</th>
                      <th className="py-2 pr-3">Action</th>
                      <th className="py-2 pr-3">Member</th>
                      <th className="py-2 pr-3">Details</th>
                      <th className="py-2">Performed By</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {data.history.map((h) => (
                      <tr key={h._id}>
                        <td className="whitespace-nowrap py-2.5 pr-3 text-muted-foreground">{formatDateTime(h.createdAt)}</td>
                        <td className="py-2.5 pr-3">
                          <span className={cn("whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold", h.action === "Assigned" || h.action === "Reservation converted" ? "bg-success/15 text-success" : h.action === "Released" || h.action === "Reservation released" ? "bg-destructive/10 text-destructive" : h.action === "Capacity changed" ? "bg-primary/10 text-primary" : "bg-warning/15 text-warning-foreground")}>
                            {h.action}
                          </span>
                        </td>
                        <td className="py-2.5 pr-3 font-medium text-foreground">{h.subject ?? "—"}</td>
                        <td className="py-2.5 pr-3 text-foreground/80">
                          {h.fromLabel || h.toLabel ? `${h.fromLabel ?? "—"} → ${h.toLabel ?? "—"}` : (h.detail ?? "—")}
                          {(h.fromLabel || h.toLabel) && h.detail && <span className="block text-xs text-muted-foreground">{h.detail}</span>}
                        </td>
                        <td className="py-2.5 text-foreground/80">{h.performedBy}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      ) : null}

      {modal === "assign" && (
        <Modal title="Assign Seats" onClose={() => setModal(null)}>
          <p className="mb-3 text-sm text-muted-foreground">{available} seat{available === 1 ? "" : "s"} available. Only members without a seat are listed.</p>
          <MemberPicker members={unseated} picked={picked} setPicked={setPicked} emptyText="Every member already has a seat." />
          {formError && <p className="mt-3 text-xs font-medium text-destructive">{formError}</p>}
          <ModalActions onCancel={() => setModal(null)} onSubmit={submitModal} label={`Assign ${picked.size || ""} Seat${picked.size === 1 ? "" : "s"}`} />
        </Modal>
      )}
      {modal === "release" && (
        <Modal title="Release Seats" onClose={() => setModal(null)}>
          <p className="mb-3 rounded-xl border border-warning/30 bg-warning/10 px-3.5 py-2.5 text-xs text-warning-foreground">
            Releasing a seat only frees it for someone else. The member stays in the organization and their VivaLoops account is not changed.
          </p>
          <MemberPicker members={seated} picked={picked} setPicked={setPicked} emptyText="No members hold a seat." />
          {formError && <p className="mt-3 text-xs font-medium text-destructive">{formError}</p>}
          <ModalActions onCancel={() => setModal(null)} onSubmit={submitModal} label="Continue" tone="destructive" />
        </Modal>
      )}
      {modal === "reassign" && (
        <Modal title="Reassign Seat" onClose={() => setModal(null)}>
          <div className="flex flex-col gap-4">
            <label className="flex flex-col gap-1.5 text-sm font-medium text-foreground">
              From (current seat holder)
              <select value={fromId} onChange={(e) => setFromId(e.target.value)} className={control}>
                <option value="">Select member</option>
                {seated.map((m) => <option key={m.memberId} value={m.memberId}>{m.name || m.email}{m.departmentName ? ` · ${m.departmentName}` : ""}</option>)}
              </select>
            </label>
            <label className="flex flex-col gap-1.5 text-sm font-medium text-foreground">
              To (member without a seat)
              <select value={toId} onChange={(e) => setToId(e.target.value)} className={control}>
                <option value="">Select member</option>
                {unseated.map((m) => <option key={m.memberId} value={m.memberId}>{m.name || m.email}{m.departmentName ? ` · ${m.departmentName}` : ""}</option>)}
              </select>
            </label>
          </div>
          {formError && <p className="mt-3 text-xs font-medium text-destructive">{formError}</p>}
          <ModalActions onCancel={() => setModal(null)} onSubmit={submitModal} label="Reassign" />
        </Modal>
      )}
      {modal === "capacity" && (
        <Modal title="Seat Capacity" onClose={() => setModal(null)}>
          <label className="flex flex-col gap-1.5 text-sm font-medium text-foreground">
            Total seats for {org?.name}
            <input type="number" min={0} step={1} value={capacityInput} onChange={(e) => setCapacityInput(e.target.value)} placeholder="Not configured" className={control} />
          </label>
          <p className="mt-2 text-xs text-muted-foreground">
            Enter the number of seats the organization is entitled to (from its agreement). It can&apos;t be lower than the {(s?.assigned ?? 0) + (s?.reserved ?? 0)} seats already assigned or reserved. Leave empty to mark it not configured.
          </p>
          {formError && <p className="mt-3 text-xs font-medium text-destructive">{formError}</p>}
          <ModalActions onCancel={() => setModal(null)} onSubmit={submitModal} label="Save Capacity" />
        </Modal>
      )}
      {modal === "reserve" && (
        <Modal title="Invite & Reserve Seat" onClose={() => (busy ? undefined : setModal(null))}>
          <div className="flex flex-col gap-4">
            <p className="text-xs text-muted-foreground">
              Sends a VivaLoops invitation through Invitation Management (or reuses a pending one for this email) and holds a seat until it&apos;s accepted, expires or is revoked. {available} seat{available === 1 ? "" : "s"} available.
            </p>
            <label className="flex flex-col gap-1.5 text-sm font-medium text-foreground">
              <span>Email <span className="text-destructive">*</span></span>
              <input type="email" value={invite.email} onChange={(e) => setInvite({ ...invite, email: e.target.value })} className={control} />
            </label>
            <label className="flex flex-col gap-1.5 text-sm font-medium text-foreground">
              Full Name
              <input value={invite.fullName} onChange={(e) => setInvite({ ...invite, fullName: e.target.value })} className={control} />
            </label>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="flex flex-col gap-1.5 text-sm font-medium text-foreground">
                Department
                <select value={invite.departmentId} onChange={(e) => setInvite({ ...invite, departmentId: e.target.value, teamId: "" })} className={control}>
                  <option value="">No department</option>
                  {(structure.departments ?? []).map((d) => <option key={d._id} value={d._id}>{d.name}</option>)}
                </select>
              </label>
              <label className="flex flex-col gap-1.5 text-sm font-medium text-foreground">
                Team
                <select value={invite.teamId} onChange={(e) => setInvite({ ...invite, teamId: e.target.value })} disabled={teams.length === 0} className={cn(control, "disabled:opacity-60")}>
                  <option value="">No team</option>
                  {teams.map((t) => <option key={t._id} value={t._id}>{t.name}</option>)}
                </select>
              </label>
            </div>
          </div>
          {formError && <p className="mt-3 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive">{formError}</p>}
          <div className="mt-4 flex items-center justify-end gap-3">
            <button type="button" onClick={() => setModal(null)} disabled={busy} className={cn("rounded-xl border border-border bg-card px-4 py-2.5 text-sm font-semibold text-foreground hover:bg-muted", FOCUS)}>Cancel</button>
            <button type="button" onClick={submitModal} disabled={busy} className={btnPrimary}>
              {busy && <LoaderCircle className="size-4 animate-spin" />} Send & Reserve
            </button>
          </div>
        </Modal>
      )}

      {pending && (
        <ConfirmDialog
          title={
            pending.kind === "assign" ? `Assign ${pending.members.length === 1 ? "a seat" : `${pending.members.length} seats`}?`
            : pending.kind === "release" ? `Release ${pending.members.length === 1 ? "this seat" : `${pending.members.length} seats`}?`
            : pending.kind === "reassign" ? "Reassign this seat?"
            : pending.kind === "capacity" ? "Change seat capacity?"
            : "Release this reservation?"
          }
          description={
            pending.kind === "assign" ? (
              <span>{pending.members.length === 1 ? <span className="font-medium text-foreground">{pending.members[0].name || pending.members[0].email}</span> : `${pending.members.length} members`} will receive a seat from {org?.name}. {Math.max(0, available - pending.members.length)} seats will remain available.</span>
            ) : pending.kind === "release" ? (
              <span>{pending.members.length === 1 ? <span className="font-medium text-foreground">{pending.members[0].name || pending.members[0].email}</span> : `${pending.members.length} members`} will no longer hold a seat. They stay in the organization and their accounts are not changed.</span>
            ) : pending.kind === "reassign" ? (
              <span>The seat held by <span className="font-medium text-foreground">{pending.from.name || pending.from.email}</span> moves to <span className="font-medium text-foreground">{pending.to.name || pending.to.email}</span>. Neither account is changed.</span>
            ) : pending.kind === "capacity" ? (
              <span>Seat capacity for {org?.name} changes from <span className="font-medium text-foreground">{s?.capacity ?? "Not configured"}</span> to <span className="font-medium text-foreground">{pending.capacity ?? "Not configured"}</span>.</span>
            ) : (
              <span>The seat held for <span className="font-medium text-foreground">{pending.reservation.email}</span> is released. Their invitation isn&apos;t revoked; manage it in Invitation Management.</span>
            )
          }
          tone={pending.kind === "release" || pending.kind === "releaseReservation" ? "destructive" : "default"}
          confirmLabel={
            pending.kind === "assign" ? "Assign" : pending.kind === "release" ? "Release seats" : pending.kind === "reassign" ? "Reassign" : pending.kind === "capacity" ? "Save capacity" : "Release reservation"
          }
          busy={busy}
          onCancel={() => setPending(null)}
          onConfirm={runPending}
        />
      )}
    </div>
  );
}
