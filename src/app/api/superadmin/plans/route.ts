import { NextResponse } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/auth-guard";
import { createAdminClient } from "@/lib/supabase/server";
import { MODULE_KEYS } from "@/lib/permissions";
import { bundleFromDraft, diffBundles, draftFromBundle, featureLabel, hasLoss, moduleLabel, type PlanChange } from "@/lib/plans";
import { clearExcludedFeatures } from "@/lib/plan-sync";

const PlanSchema = z.object({
  id: z.string().uuid().nullable().optional(),
  name: z.string().trim().min(1, "Every plan needs a name.").max(60),
  description: z.string().trim().max(300).default(""),
  offer_price: z.number().min(0),
  original_price: z.number().min(0),
  is_active: z.boolean(),
  modules: z.array(z.enum(MODULE_KEYS as unknown as [string, ...string[]])),
  excluded_features: z.array(z.string()).default([]),
  custom_email_domain: z.boolean().default(false),
});

const BodySchema = z.object({ plans: z.array(PlanSchema).min(1), confirm: z.boolean().optional() });

function summarize(change: PlanChange, extra: string[]) {
  const parts = [...extra];
  if (change.modulesGained.length) parts.push(`added ${change.modulesGained.map(moduleLabel).join(", ")}`);
  if (change.modulesLost.length) parts.push(`removed ${change.modulesLost.map(moduleLabel).join(", ")}`);
  if (change.featuresGained.length) parts.push(`enabled ${change.featuresGained.map(featureLabel).join(", ")}`);
  if (change.featuresLost.length) parts.push(`disabled ${change.featuresLost.map(featureLabel).join(", ")}`);
  if (change.emailDomainLost) parts.push("removed custom email domain");
  return parts.length ? parts.join("; ") : "no changes";
}

export async function PUT(request: Request) {
  let guard;
  try { guard = await requireRole("superadmin"); } catch (response) { return response as Response; }

  const parsed = BodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid request." }, { status: 400 });
  const { plans, confirm } = parsed.data;

  const names = plans.map((plan) => plan.name.toLowerCase());
  if (new Set(names).size !== names.length) return NextResponse.json({ error: "Plan names must be unique." }, { status: 400 });
  const priceError = plans.find((plan) => plan.original_price < plan.offer_price);
  if (priceError) return NextResponse.json({ error: `${priceError.name}: the original price cannot be lower than the offer price.` }, { status: 400 });

  const admin = createAdminClient();
  const { data: existingRows } = await admin.from("subscription_plans").select("*");
  const existing = (existingRows ?? []) as Record<string, any>[];
  const byId = new Map(existing.map((plan) => [plan.id as string, plan]));
  const takenNames = new Set(existing.filter((plan) => !plans.some((p) => p.id === plan.id)).map((plan) => String(plan.name).toLowerCase()));
  const clash = plans.find((plan) => takenNames.has(plan.name.toLowerCase()));
  if (clash) return NextResponse.json({ error: `A plan named ${clash.name} already exists.` }, { status: 400 });
  const unknown = plans.find((plan) => plan.id && !byId.has(plan.id));
  if (unknown) return NextResponse.json({ error: "One of these plans no longer exists. Reload the page." }, { status: 404 });

  const { data: companyRows } = await admin.from("companies").select("plan_id, status");
  const companies = (companyRows ?? []) as { plan_id: string | null; status: string }[];
  const activeCompanies = (planId: string) => companies.filter((company) => company.plan_id === planId && company.status === "active").length;

  const prepared = plans.map((plan) => {
    const before = plan.id ? byId.get(plan.id) : null;
    const bundle = bundleFromDraft({ modules: plan.modules as any, excludedFeatures: plan.excluded_features, customEmailDomain: plan.custom_email_domain });
    const change = diffBundles(before?.feature_bundle ?? {}, bundle);
    const deactivated = !!before && before.is_active === true && plan.is_active === false;
    const affected = before ? activeCompanies(before.id) : 0;
    return { plan, before, bundle, change, deactivated, affected };
  });

  const impacts = prepared
    .filter((item) => item.affected > 0 && (hasLoss(item.change) || item.deactivated))
    .map((item) => ({
      planName: item.plan.name,
      companies: item.affected,
      modulesLost: item.change.modulesLost.map(moduleLabel),
      featuresLost: item.change.featuresLost.map(featureLabel),
      emailDomainLost: item.change.emailDomainLost,
      deactivated: item.deactivated,
    }));
  if (impacts.length > 0 && !confirm) return NextResponse.json({ needsConfirm: true, impacts }, { status: 409 });

  const { data: maxOrder } = await admin.from("subscription_plans").select("sort_order").order("sort_order", { ascending: false }).limit(1).maybeSingle();
  let nextOrder = (maxOrder?.sort_order ?? 0) + 1;
  const changedBy = guard.user.email ?? guard.user.id;
  const saved: string[] = [];

  for (const item of prepared) {
    const { plan, before, bundle, change } = item;
    const fields = {
      name: plan.name,
      description: plan.description || null,
      offer_price: plan.offer_price,
      original_price: plan.original_price,
      is_active: plan.is_active,
      feature_bundle: bundle,
      updated_at: new Date().toISOString(),
    };

    if (!before) {
      const { data: created, error } = await admin.from("subscription_plans").insert({ ...fields, sort_order: nextOrder++ }).select("id").single();
      if (error) return NextResponse.json({ error: `${plan.name}: ${error.message}` }, { status: 400 });
      await admin.from("plan_change_log").insert({
        plan_id: created.id, plan_name: plan.name, action: "created", summary: `created with ${plan.modules.length} module(s)`,
        details: { after: bundle }, affected_companies: 0, changed_by: guard.user.id, changed_by_name: changedBy,
      });
      saved.push(plan.name);
      continue;
    }

    const extra: string[] = [];
    if (before.name !== plan.name) extra.push(`renamed from ${before.name}`);
    if (Number(before.offer_price) !== plan.offer_price || Number(before.original_price) !== plan.original_price) extra.push(`price ${plan.offer_price} (was ${before.offer_price})`);
    if ((before.description ?? "") !== plan.description) extra.push("description changed");
    if (before.is_active !== plan.is_active) extra.push(plan.is_active ? "put on sale" : "taken off sale");
    const contentSame = JSON.stringify(draftFromBundle(before.feature_bundle)) === JSON.stringify(draftFromBundle(bundle));
    if (contentSame && extra.length === 0) continue;

    const { error } = await admin.from("subscription_plans").update(fields).eq("id", before.id);
    if (error) return NextResponse.json({ error: `${plan.name}: ${error.message}` }, { status: 400 });
    const cleared = await clearExcludedFeatures(admin, before.id, bundle);
    if (cleared.templates || cleared.employees) extra.push(`cleared disabled features from ${cleared.templates} template(s) and ${cleared.employees} employee override(s)`);
    await admin.from("plan_change_log").insert({
      plan_id: before.id, plan_name: plan.name, action: "updated", summary: summarize(change, extra),
      details: { before: before.feature_bundle, after: bundle }, affected_companies: item.affected, changed_by: guard.user.id, changed_by_name: changedBy,
    });
    saved.push(plan.name);
  }

  return NextResponse.json({ ok: true, saved });
}
