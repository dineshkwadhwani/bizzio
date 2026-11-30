import { createClient } from "./supabase/server";
import type { InsightContext } from "./insights";
import { effectiveToggles, hasCapability, moduleEnabled } from "./permissions";

/** Loads the signed-in employee's access context, mirroring the employee app layout. */
export async function loadInsightContext(): Promise<InsightContext | null> {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const { data: employee } = await supabase
    .from("employees")
    .select("*, permission_templates(toggles), titles(default_permission_template_id)")
    .eq("user_id", user.id)
    .maybeSingle();
  if (!employee) return null;

  const template = Array.isArray((employee as any).permission_templates) ? (employee as any).permission_templates[0] : (employee as any).permission_templates;
  const title = Array.isArray((employee as any).titles) ? (employee as any).titles[0] : (employee as any).titles;
  const { data: titleTemplate } = title?.default_permission_template_id
    ? await supabase.from("permission_templates").select("toggles").eq("id", title.default_permission_template_id).maybeSingle()
    : { data: null };
  const toggles = effectiveToggles(titleTemplate?.toggles ?? template?.toggles, employee.permission_overrides);

  const { data: company } = await supabase.from("companies").select("plan_id").eq("id", employee.company_id).maybeSingle();
  const { data: plan } = company?.plan_id
    ? await supabase.from("subscription_plans").select("feature_bundle, is_active").eq("id", company.plan_id).maybeSingle()
    : { data: null };
  const featureBundle = plan?.is_active ? ((plan.feature_bundle ?? {}) as Record<string, any>) : {};
  const { data: override } = await supabase
    .from("company_feature_overrides")
    .select("enabled")
    .eq("company_id", employee.company_id)
    .eq("feature_key", "finance_reports")
    .maybeSingle();

  return {
    employee,
    toggles,
    featureBundle,
    canFinance: moduleEnabled(featureBundle, "finance") && hasCapability(employee, "finance"),
    canOperationsReports: moduleEnabled(featureBundle, "operations") && (hasCapability(employee, "operations") || hasCapability(employee, "finance")),
    financeReportsEnabled: override?.enabled ?? true,
  };
}
