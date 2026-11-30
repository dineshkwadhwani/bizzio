import type { SupabaseClient } from "@supabase/supabase-js";
import { excludedFeatures } from "./plans";

/**
 * Switches off, in every permission template and individual override of the
 * companies on a plan (or of one company, when `onlyCompanyId` is given), the features that plan excludes. Excluded features are
 * not checked by every screen, so they are cleared where they are granted.
 * Whole modules a plan lacks are left alone: the module guards already block
 * them, and the settings come back if the company upgrades.
 */
export async function clearExcludedFeatures(admin: SupabaseClient, planId: string, bundle: Record<string, any>, onlyCompanyId?: string) {
  const excluded = excludedFeatures(bundle);
  if (excluded.length === 0) return { templates: 0, employees: 0 };

  const companyQuery = admin.from("companies").select("id").eq("plan_id", planId);
  const { data: companies } = onlyCompanyId ? await companyQuery.eq("id", onlyCompanyId) : await companyQuery;
  const companyIds = (companies ?? []).map((company) => company.id);
  if (companyIds.length === 0) return { templates: 0, employees: 0 };

  const clear = (toggles: Record<string, any> | null) => {
    const next = { ...(toggles ?? {}) };
    let changed = false;
    for (const key of excluded) {
      if (next[key] === true) { next[key] = false; changed = true; }
    }
    return changed ? next : null;
  };

  let templates = 0;
  const { data: templateRows } = await admin.from("permission_templates").select("id, toggles").in("company_id", companyIds);
  for (const row of templateRows ?? []) {
    const next = clear(row.toggles);
    if (next) {
      await admin.from("permission_templates").update({ toggles: next }).eq("id", row.id);
      templates += 1;
    }
  }

  let employees = 0;
  const { data: employeeRows } = await admin.from("employees").select("id, permission_overrides").in("company_id", companyIds).not("permission_overrides", "is", null);
  for (const row of employeeRows ?? []) {
    const next = clear(row.permission_overrides);
    if (next) {
      await admin.from("employees").update({ permission_overrides: next }).eq("id", row.id);
      employees += 1;
    }
  }
  return { templates, employees };
}

/** A company's plan, or null when it has none. `isActive` is false for a plan that is off sale. */
export async function companyPlanBundle(admin: SupabaseClient, companyId: string | null | undefined) {
  if (!companyId) return null;
  const { data: company } = await admin.from("companies").select("plan_id").eq("id", companyId).maybeSingle();
  if (!company?.plan_id) return null;
  const { data: plan } = await admin.from("subscription_plans").select("name, feature_bundle, is_active").eq("id", company.plan_id).maybeSingle();
  return plan ? { name: plan.name as string, bundle: (plan.feature_bundle ?? {}) as Record<string, any>, isActive: plan.is_active === true } : null;
}
