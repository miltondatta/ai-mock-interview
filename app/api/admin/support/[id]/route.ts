import { NextRequest, NextResponse } from "next/server";
import { api } from "@/convex/_generated/api";
import { getAdminSession, getConvexClient } from "@/lib/adminAuth";
import { planErrorResponse } from "@/lib/adminPlans";

export const dynamic = "force-dynamic";

// GET /api/admin/support/:id - ticket, conversation, internal notes, history.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const { id } = await params;
  try {
    return NextResponse.json(await getConvexClient().query(api.support.AdminGetSupportTicket, { token: session.token, id }));
  } catch (e) {
    return planErrorResponse(e, "Unable to load the ticket. Please try again.");
  }
}

// POST /api/admin/support/:id
//   { action: "respond" | "note", body }
//   { action: "update", status?, priority?, category?, assigneeKey?, resolution? }
// Responses are recorded but not delivered (no email/notification service).
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const { id } = await params;
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const opt = (k: string) => (typeof body?.[k] === "string" ? (body[k] as string) : undefined);
  const convex = getConvexClient();
  try {
    if (body?.action === "respond" || body?.action === "note") {
      const result = await convex.mutation(api.support.AdminAddTicketMessage, {
        token: session.token,
        ticketId: id,
        kind: body.action === "respond" ? "response" : "note",
        body: opt("body") ?? "",
      });
      return NextResponse.json(result);
    }
    if (body?.action === "update") {
      const result = await convex.mutation(api.support.AdminUpdateSupportTicket, {
        token: session.token,
        ticketId: id,
        status: opt("status"),
        priority: opt("priority"),
        category: opt("category"),
        assigneeKey: opt("assigneeKey"),
        resolution: opt("resolution"),
      });
      return NextResponse.json(result);
    }
    return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  } catch (e) {
    return planErrorResponse(e, "Unable to update the ticket. Please try again.");
  }
}
