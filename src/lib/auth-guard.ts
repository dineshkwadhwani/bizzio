import { createClient } from "@/lib/supabase/server";
import { effectiveToggles, hasPermission, moduleEnabled } from "@/lib/permissions";
import type { ModuleKey } from "@/lib/permissions";

/** Throws if the current request isn't authenticated as the given role(s). */
export async function requireRole(...roles: Array<"superadmin" | "company_admin" | "employee">) {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Response("Unauthorized", { status: 401 });

  const { data: profile } = await supabase
    .from("users")
    .select("role, company_id, status")
    .eq("id", user.id)
    .single();

  if (!profile || profile.status === "disabled" || !roles.includes(profile.role)) {
    throw new Response("Forbidden", { status: 403 });
  }

  if (profile.role !== "superadmin" && profile.company_id) {
    const { data: company } = await supabase
      .from("companies")
      .select("status")
      .eq("id", profile.company_id)
      .maybeSingle();
    if (company?.status !== "active") throw new Response("Company account is not active", { status: 403 });
  }

  if (profile.role === "employee") {
    const { data: employee } = await supabase
      .from("employees")
      .select("status, left_at")
      .eq("user_id", user.id)
      .maybeSingle();
    if (!employee || employee.status !== "active" || employee.left_at) {
      throw new Response("Forbidden", { status: 403 });
    }
  }

  return { user, profile, supabase };
}

/** Authenticates an employee and verifies that the company's package includes a module. */
export async function requireModule(module: ModuleKey) {
  const guard = await requireRole("employee");
  const { data: employee } = await guard.supabase
    .from("employees")
    .select("id, company_id, status, left_at")
    .eq("user_id", guard.user.id)
    .single();
  if (!employee || employee.status !== "active" || employee.left_at) throw new Response("Forbidden", { status: 403 });
  const { data: company } = await guard.supabase.from("companies").select("plan_id").eq("id", employee.company_id).maybeSingle();
  const { data: plan } = company?.plan_id
    ? await guard.supabase.from("subscription_plans").select("feature_bundle, is_active").eq("id", company.plan_id).maybeSingle()
    : { data: null };
  if (!plan?.is_active || !moduleEnabled((plan?.feature_bundle ?? {}) as Record<string, any>, module)) {
    throw new Response(`This company does not have access to the ${module} module.`, { status: 403 });
  }
  return { ...guard, employee };
}

/**
 * Throws 403 unless the employee's effective permissions (title template, else
 * their own template, plus overrides) include `permission`. Mirrors how the
 * navigation decides what to show, so a hidden feature is also refused.
 */
export async function assertEmployeePermission(
  supabase: Awaited<ReturnType<typeof requireRole>>["supabase"],
  userId: string,
  permission: string,
) {
  const { data: employee } = await supabase
    .from("employees")
    .select("permission_overrides, permission_templates(toggles), titles(default_permission_template_id)")
    .eq("user_id", userId)
    .single();
  if (!employee) throw new Response("Forbidden", { status: 403 });
  const template = Array.isArray((employee as any).permission_templates) ? (employee as any).permission_templates[0] : (employee as any).permission_templates;
  const title = Array.isArray((employee as any).titles) ? (employee as any).titles[0] : (employee as any).titles;
  const { data: titleTemplate } = title?.default_permission_template_id
    ? await supabase.from("permission_templates").select("toggles").eq("id", title.default_permission_template_id).maybeSingle()
    : { data: null };
  const toggles = effectiveToggles(titleTemplate?.toggles ?? template?.toggles, employee.permission_overrides);
  if (!hasPermission(toggles, permission)) throw new Response("You do not have permission to do this.", { status: 403 });
}

/** Authenticates an active employee and requires one specific permission. */
export async function requireEmployeePermission(permission: string) {
  const guard = await requireRole("employee");
  await assertEmployeePermission(guard.supabase, guard.user.id, permission);
  return guard;
}

/** Throws if the caller is not an active finance employee for this company. */
export async function requireFinance(permission?: string) {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Response("Unauthorized", { status: 401 });

  const { data: employee } = await supabase
    .from("employees")
    .select("id, company_id, is_finance, finance_scope, status, left_at, permission_overrides, permission_templates(toggles)")
    .eq("user_id", user.id)
    .single();

  if (
    !employee ||
    employee.status !== "active" ||
    employee.left_at ||
    !employee.is_finance
  ) {
    throw new Response("Forbidden", { status: 403 });
  }

  const { data: company } = await supabase.from("companies").select("plan_id").eq("id", employee.company_id).maybeSingle();
  const { data: plan } = company?.plan_id
    ? await supabase.from("subscription_plans").select("feature_bundle, is_active").eq("id", company.plan_id).maybeSingle()
    : { data: null };
  if (!plan?.is_active || !moduleEnabled((plan?.feature_bundle ?? {}) as Record<string, any>, "finance")) {
    throw new Response("This company does not have access to the Finance module.", { status: 403 });
  }
  const template = Array.isArray((employee as any).permission_templates) ? (employee as any).permission_templates[0] : (employee as any).permission_templates;
  if (permission && !hasPermission(effectiveToggles(template?.toggles, employee.permission_overrides), permission)) {
    throw new Response("The required Finance permission is not enabled.", { status: 403 });
  }

  return { user, employee, supabase, finance_scope: employee.finance_scope };
}

/** Allows employees who are explicitly Operations users. */
export async function requireOperations(permission?: string) {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Response("Unauthorized", { status: 401 });
  const { data: employee } = await supabase
    .from("employees")
    .select("id, company_id, is_operations, is_finance, finance_scope, status, left_at, permission_overrides, permission_templates(toggles)")
    .eq("user_id", user.id)
    .single();
  if (!employee || employee.status !== "active" || employee.left_at || !employee.is_operations) {
    throw new Response("Forbidden", { status: 403 });
  }
  const { data: company } = await supabase.from("companies").select("plan_id").eq("id", employee.company_id).maybeSingle();
  const { data: plan } = company?.plan_id
    ? await supabase.from("subscription_plans").select("feature_bundle, is_active").eq("id", company.plan_id).maybeSingle()
    : { data: null };
  if (!plan?.is_active || !moduleEnabled((plan?.feature_bundle ?? {}) as Record<string, any>, "finance")) throw new Response("This company does not have access to the Operations module.", { status: 403 });
  const template = Array.isArray((employee as any).permission_templates) ? (employee as any).permission_templates[0] : (employee as any).permission_templates;
  if (permission && !hasPermission(effectiveToggles(template?.toggles, employee.permission_overrides), permission)) throw new Response("The required Operations permission is not enabled.", { status: 403 });
  return { user, employee, supabase, finance_scope: employee.finance_scope };
}

/** Sales capability is used for the Sales workspace, including quotations. */
export async function requireSales(permission = "sales_quotations") {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Response("Unauthorized", { status: 401 });
  const { data: employee } = await supabase
    .from("employees")
    .select("id, company_id, is_finance, is_sales, finance_scope, status, left_at, permission_overrides, permission_templates(toggles)")
    .eq("user_id", user.id)
    .single();
  const template = Array.isArray((employee as any)?.permission_templates)
    ? (employee as any).permission_templates[0]
    : (employee as any)?.permission_templates;
  const toggles = effectiveToggles(template?.toggles, employee?.permission_overrides);
  if (!employee || employee.status !== "active" || employee.left_at || !employee.is_sales || toggles[permission] !== true) {
    throw new Response("Forbidden", { status: 403 });
  }
  const { data: company } = await supabase.from("companies").select("plan_id").eq("id", employee.company_id).maybeSingle();
  const { data: plan } = company?.plan_id
    ? await supabase.from("subscription_plans").select("feature_bundle, is_active").eq("id", company.plan_id).maybeSingle()
    : { data: null };
  if (!plan?.is_active || !moduleEnabled((plan?.feature_bundle ?? {}) as Record<string, any>, "finance")) throw new Response("This company does not have access to the Sales module.", { status: 403 });
  return { user, employee, supabase, finance_scope: employee.finance_scope };
}
