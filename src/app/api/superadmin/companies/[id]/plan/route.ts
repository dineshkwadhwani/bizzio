import { NextResponse } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/auth-guard";
import { createAdminClient } from "@/lib/supabase/server";
import { describePlanChange, diffBundles } from "@/lib/plans";
import { clearExcludedFeatures } from "@/lib/plan-sync";
import { writeAuditLog } from "@/lib/audit-log";

const Schema = z.object({ plan_id: z.string().uuid(), confirm: z.boolean().optional() });

/**
 * Moves a company to another plan (upgrade or downgrade). The first call returns
 * what the company gains and loses; the change is made only when sent again with
 * `confirm: true`.
 */
export async function POST(request: Request, { params }: { params: { id: string } }) {
  let guard;
  try { guard = await requireRole("superadmin"); } catch (response) { return response as Response; }

  const parsed = Schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Choose a plan." }, { status: 400 });

  const admin = createAdminClient();
  const { data: company } = await admin.from("companies").select("id, name, plan_id").eq("id", params.id).maybeSingle();
  if (!company) return NextResponse.json({ error: "Company not found." }, { status: 404 });
  if (company.plan_id === parsed.data.plan_id) return NextResponse.json({ error: "The company is already on this plan." }, { status: 400 });

  const { data: next } = await admin.from("subscription_plans").select("id, name, is_active, feature_bundle").eq("id", parsed.data.plan_id).maybeSingle();
  if (!next) return NextResponse.json({ error: "Plan not found." }, { status: 404 });
  // Every access check needs an active plan, so moving a company onto an inactive one would lock everyone out.
  if (!next.is_active) return NextResponse.json({ error: `${next.name} is not on sale. Put it on sale on the Plans page first, otherwise the company would lose access.` }, { status: 400 });

  const { data: current } = company.plan_id
    ? await admin.from("subscription_plans").select("id, name, feature_bundle").eq("id", company.plan_id).maybeSingle()
    : { data: null };
  const change = diffBundles(current?.feature_bundle ?? {}, next.feature_bundle ?? {});
  const summary = describePlanChange(change);

  if (!parsed.data.confirm) {
    return NextResponse.json({ needsConfirm: true, from: current?.name ?? "No plan", to: next.name, ...summary }, { status: 409 });
  }

  const { error } = await admin.from("companies").update({ plan_id: next.id }).eq("id", company.id);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  // Features the new plan leaves out are switched off in this company's templates.
  const cleared = await clearExcludedFeatures(admin, next.id, next.feature_bundle ?? {}, company.id);
  await writeAuditLog({
    superadminUserId: guard.user.id,
    companyId: company.id,
    actionType: "plan_changed",
    entityType: "company",
    entityId: company.id,
    details: { from: current?.name ?? null, to: next.name, gained: summary.gains, lost: summary.losses, templates_cleared: cleared.templates, overrides_cleared: cleared.employees },
  });
  return NextResponse.json({ ok: true, plan: next.name });
}
