import { NextResponse } from "next/server";

// Server-side helpers for the Roles & Permissions API routes (M6). Used only
// from admin-authenticated API routes.

type ConvexErrorData = {
  code?: string;
  message?: string;
  fieldErrors?: Record<string, string>;
};

// Converts a ConvexError thrown by convex/adminRbac.ts into a JSON response
// with a clear message (other errors become a generic 500).
export function rbacErrorResponse(e: unknown, fallback: string) {
  const data = (e as { data?: unknown })?.data as ConvexErrorData | undefined;
  if (data && typeof data === "object" && data.code) {
    const status =
      data.code === "NOT_FOUND"
        ? 404
        : data.code === "FORBIDDEN"
          ? 403
          : data.code === "NAME_EXISTS" || data.code === "ROLE_IN_USE"
            ? 409
            : 400;
    const error = data.message ?? (data.fieldErrors ? Object.values(data.fieldErrors)[0] : null) ?? "Please fix the highlighted fields.";
    return NextResponse.json({ error, code: data.code, fieldErrors: data.fieldErrors }, { status });
  }
  if (e instanceof Error && e.message.includes("Unauthorized")) {
    return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  }
  console.error(fallback, e instanceof Error ? e.message : e);
  return NextResponse.json({ error: fallback }, { status: 500 });
}

export function readString(body: Record<string, unknown> | null, key: string, max = 300) {
  const v = body?.[key];
  return typeof v === "string" ? v.slice(0, max) : "";
}

export function readStringList(body: Record<string, unknown> | null, key: string, max = 200) {
  const v = body?.[key];
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, max) : [];
}
