import { NextRequest, NextResponse } from "next/server";
import { api } from "@/convex/_generated/api";
import { getAdminSession, getConvexClient } from "@/lib/adminAuth";
import { readString } from "@/lib/adminRbac";
import { listClerkPlans, planErrorResponse } from "@/lib/adminPlans";
import { readContractInput, readDate, validatePlanKey } from "@/lib/adminContracts";

export const dynamic = "force-dynamic";

async function idFrom(params: Promise<{ id: string }>) {
  const { id } = await params;
  return /^[A-Za-z0-9_-]{1,64}$/.test(id) ? id : null;
}

// GET /api/admin/billing/contracts/:id - contract with its history.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const id = await idFrom(params);
  if (!id) return NextResponse.json({ error: "Contract not found." }, { status: 404 });
  try {
    const data = await getConvexClient().query(api.billing.AdminGetContract, { token: session.token, contractId: id });
    if (!data.contract.planName && data.contract.planKey) {
      const plan = (await listClerkPlans().catch(() => [])).find((p) => p.slug === data.contract.planKey);
      if (plan) data.contract.planName = plan.name;
    }
    return NextResponse.json(data);
  } catch (e) {
    return planErrorResponse(e, "Unable to load the contract.");
  }
}

// PATCH /api/admin/billing/contracts/:id
//   action "update"                       : edit contract details
//   action "activate" | "expire"          : lifecycle transition
//   action "terminate" { reason }         : end early
//   action "renew" { newTermEnd, renewalNotes }
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const id = await idFrom(params);
  if (!id) return NextResponse.json({ error: "Contract not found." }, { status: 404 });
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const action = readString(body, "action", 20);
  const convex = getConvexClient();
  try {
    if (action === "update") {
      const input = readContractInput(body);
      const planError = await validatePlanKey(session.token, input.planKey);
      if (planError) return NextResponse.json({ error: planError, fieldErrors: { planKey: planError } }, { status: 400 });
      // AdminUpdateContract already returns { ok: true }.
      const result = await convex.mutation(api.billing.AdminUpdateContract, { token: session.token, contractId: id, ...input, actor: session.username });
      return NextResponse.json(result);
    }
    if (["activate", "expire", "terminate", "renew"].includes(action)) {
      const result = await convex.mutation(api.billing.AdminContractAction, {
        token: session.token,
        contractId: id,
        action,
        reason: readString(body, "reason", 500) || undefined,
        newTermEnd: readDate(body, "newTermEnd") ?? undefined,
        renewalNotes: readString(body, "renewalNotes", 1000) || undefined,
        actor: session.username,
      });
      return NextResponse.json({ ok: true, ...result });
    }
    return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  } catch (e) {
    return planErrorResponse(e, "Unable to update the contract.");
  }
}
