import { NextResponse } from "next/server";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { getConvexClient } from "@/lib/adminAuth";
import { getAdminUserDirectory, type AdminUserStatus } from "@/lib/adminUsers";

// Server-side organization helpers (M4). Used only from admin-authenticated
// API routes and server pages.

type ConvexErrorData = {
  code?: string;
  message?: string;
  fieldErrors?: Record<string, string>;
  existingId?: string;
  existingName?: string;
};

// Converts a ConvexError thrown by convex/adminOrganizations.ts into a JSON
// response with a clear message (other errors become a generic 500).
export function organizationErrorResponse(e: unknown, fallback: string) {
  const data = (e as { data?: unknown })?.data as ConvexErrorData | undefined;
  if (data && typeof data === "object" && data.code) {
    const status =
      data.code === "NOT_FOUND"
        ? 404
        : data.code === "FORBIDDEN" // missing RBAC permission (M6)
          ? 403
          : data.code === "CODE_TAKEN" || data.code === "NAME_EXISTS"
            ? 409
            : 400;
    const error =
      data.message ??
      (data.code === "NAME_EXISTS"
        ? `An organization named "${data.existingName}" already exists.`
        : data.code === "CODE_TAKEN"
          ? "This organization code is already in use."
          : "Please fix the highlighted fields.");
    return NextResponse.json(
      { error, code: data.code, fieldErrors: data.fieldErrors, existingId: data.existingId, existingName: data.existingName },
      { status }
    );
  }
  console.error(fallback, e instanceof Error ? e.message : e);
  return NextResponse.json({ error: fallback }, { status: 500 });
}

export type AdminOrganizationMember = {
  memberId: string;
  userId: string; // Convex UserTable id
  routeId: string; // id for /admin/users/:id (Clerk id when available)
  name: string;
  email: string;
  imageUrl: string;
  departmentId: string | null;
  departmentName: string | null;
  teamId: string | null;
  teamName: string | null;
  position: string | null; // "Department Manager" / "Team Lead" (organization structure, not RBAC)
  role: "Candidate";
  status: AdminUserStatus;
  registeredAt: number;
  lastLoginAt: number | null;
  addedAt: number;
};

// Organization members merged with the M2 user directory (Clerk account
// status, registration and last login).
export async function getOrganizationMembers(organizationId: string, token: string): Promise<AdminOrganizationMember[]> {
  const [members, directory] = await Promise.all([
    getConvexClient().query(api.adminOrganizations.AdminListOrganizationMembers, { token, organizationId }),
    getAdminUserDirectory(token),
  ]);
  const byConvexId = new Map(directory.filter((u) => u.convexId).map((u) => [u.convexId as string, u]));
  return members.map((m) => {
    const u = byConvexId.get(m.userId);
    return {
      memberId: m.memberId,
      userId: m.userId,
      routeId: u?.id ?? m.userId,
      name: u?.fullName || m.name,
      email: u?.email || m.email,
      imageUrl: u?.imageUrl || m.imageUrl,
      departmentId: m.departmentId,
      departmentName: m.departmentName,
      teamId: m.teamId,
      teamName: m.teamName,
      position: m.isDepartmentManager ? "Department Manager" : m.isTeamLead ? "Team Lead" : null,
      role: "Candidate",
      status: u?.status ?? "No sign-in account",
      registeredAt: u?.registeredAt ?? m.userCreatedAt,
      lastLoginAt: u?.lastLoginAt ?? null,
      addedAt: m.addedAt,
    };
  });
}

// Reads organization fields from a request body (Convex re-validates them).
export function readOrganizationBody(body: Record<string, unknown> | null) {
  const s = (k: string, max = 300) => (typeof body?.[k] === "string" ? (body[k] as string).slice(0, max) : "");
  const opt = (k: string, max = 300) => s(k, max).trim() || undefined;
  return {
    name: s("name", 200),
    code: s("code", 40),
    type: s("type", 60),
    description: opt("description", 1000),
    website: opt("website", 200),
    contactName: s("contactName", 150),
    contactEmail: s("contactEmail", 320),
    contactPhone: opt("contactPhone", 40),
    addressLine: opt("addressLine", 200),
    city: opt("city", 100),
    state: opt("state", 100),
    country: opt("country", 100),
    postalCode: opt("postalCode", 20),
    status: s("status", 20) || "Active",
    logoStorageId: (opt("logoStorageId", 100) as Id<"_storage"> | undefined) ?? undefined,
    allowDuplicateName: body?.allowDuplicateName === true,
  };
}

