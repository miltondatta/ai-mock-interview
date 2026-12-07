import { NextRequest, NextResponse } from "next/server";
import { api } from "@/convex/_generated/api";
import { getAdminSession, getConvexClient } from "@/lib/adminAuth";
import { listClerkPlans, planErrorResponse } from "@/lib/adminPlans";
import { readContractInput, validatePlanKey } from "@/lib/adminContracts";

export const dynamic = "force-dynamic";

// GET /api/admin/billing/contracts - enterprise contracts, organizations and
// plan options (M7 custom plans + Clerk plans) for the contract form.
export async function GET() {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  try {
    const data = await getConvexClient().query(api.billing.AdminListContracts, { token: session.token });
    let clerkPlans: { planKey: string; name: string }[] = [];
    let clerkError: string | null = null;
    try {
      clerkPlans = (await listClerkPlans()).map((p) => ({ planKey: p.slug, name: p.name }));
    } catch {
      clerkError = "Clerk Billing plans couldn't be loaded.";
    }
    const clerkNames = new Map(clerkPlans.map((p) => [p.planKey, p.name]));
    return NextResponse.json({
      ...data,
      contracts: data.contracts.map((c) => ({ ...c, planName: c.planName ?? (c.planKey ? clerkNames.get(c.planKey) ?? null : null) })),
      planOptions: [
        ...data.customPlans.map((p) => ({ planKey: p.planKey, name: p.name, source: "custom" as const, status: p.status })),
        ...clerkPlans.map((p) => ({ ...p, source: "clerk" as const, status: "Active" })),
      ],
      clerkError,
    });
  } catch (e) {
    return planErrorResponse(e, "Unable to load enterprise contracts. Please try again.");
  }
}

// POST /api/admin/billing/contracts - create a contract (status Pending).
export async function POST(req: NextRequest) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const input = readContractInput(body);
  const planError = await validatePlanKey(session.token, input.planKey);
  if (planError) return NextResponse.json({ error: planError, fieldErrors: { planKey: planError } }, { status: 400 });
  try {
    const result = await getConvexClient().mutation(api.billing.AdminCreateContract, { token: session.token, ...input, actor: session.username });
    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    return planErrorResponse(e, "Unable to create the contract.");
  }
}
