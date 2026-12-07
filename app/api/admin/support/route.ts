import { NextRequest, NextResponse } from "next/server";
import { api } from "@/convex/_generated/api";
import { getAdminSession, getConvexClient } from "@/lib/adminAuth";
import { planErrorResponse } from "@/lib/adminPlans";

export const dynamic = "force-dynamic";

const str = (v: unknown) => (typeof v === "string" ? v : "");
const day = (v: string | null, endOfDay = false) => {
  if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return undefined;
  const t = Date.parse(`${v}T00:00:00Z`);
  return Number.isNaN(t) ? undefined : endOfDay ? t + 24 * 60 * 60 * 1000 - 1 : t;
};

// GET /api/admin/support?search=&status=&priority=&category=&assignee=&org=&from=&to=&sort=&page=
// Support ticket directory (M9). Authorised in Convex (support.view).
export async function GET(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const sp = req.nextUrl.searchParams;
  const s = (k: string) => sp.get(k)?.trim().slice(0, 200) || undefined;
  try {
    const data = await getConvexClient().query(api.support.AdminListSupportTickets, {
      token: session.token,
      search: s("search"),
      status: s("status"),
      priority: s("priority"),
      category: s("category"),
      assignee: s("assignee"),
      organizationId: s("org"),
      from: day(sp.get("from")),
      to: day(sp.get("to"), true),
      sort: s("sort"),
      page: Math.max(1, Math.floor(Number(sp.get("page")) || 1)),
    });
    return NextResponse.json(data);
  } catch (e) {
    return planErrorResponse(e, "Unable to load support tickets. Please try again.");
  }
}

// POST /api/admin/support - log a ticket on a requester's behalf (support.create).
export async function POST(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  try {
    const result = await getConvexClient().mutation(api.support.AdminCreateSupportTicket, {
      token: session.token,
      subject: str(body.subject),
      description: str(body.description),
      category: str(body.category),
      priority: str(body.priority),
      channel: str(body.channel),
      requesterUserId: str(body.requesterUserId) || undefined,
      requesterName: str(body.requesterName) || undefined,
      requesterEmail: str(body.requesterEmail) || undefined,
    });
    return NextResponse.json(result);
  } catch (e) {
    return planErrorResponse(e, "Unable to create the ticket. Please try again.");
  }
}
