import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import type { createAdminClient } from "./supabase/server";
import { sendNotification } from "./notifications";
import { moduleEnabled, type ModuleKey } from "./permissions";

/**
 * Scheduled endpoints are public to the session middleware but must present
 * `Authorization: Bearer $CRON_SECRET` (Vercel sends this automatically when
 * the CRON_SECRET environment variable is set). Fails closed when unset.
 */
export function authorizeCron(request: Request): Response | null {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: "CRON_SECRET is not configured." }, { status: 503 });

  const provided = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return null;
}

/** Active companies whose active plan includes the given module. */
export async function companyIdsWithModule(admin: ReturnType<typeof createAdminClient>, module: ModuleKey) {
  const { data } = await admin
    .from("companies")
    .select("id, subscription_plans(feature_bundle, is_active)")
    .eq("status", "active");
  return (data ?? [])
    .filter((company: any) => {
      const plan = Array.isArray(company.subscription_plans) ? company.subscription_plans[0] : company.subscription_plans;
      return plan?.is_active === true && moduleEnabled(plan.feature_bundle, module);
    })
    .map((company: any) => company.id as string);
}

export type PendingEmployee = { id: string; company_id: string; user_id: string; reporting_manager_id: string | null };

/**
 * Sends the employee reminder and one summary per manager. Each side goes only
 * to companies that switched that notification on; delivery re-checks the
 * global and company settings as well.
 */
export async function dispatchReminders(
  admin: ReturnType<typeof createAdminClient>,
  pending: PendingEmployee[],
  options: {
    employeeCompanies: Set<string>;
    managerCompanies: Set<string>;
    employee: { type: string; title: string; body: string; entityType: string };
    manager: { type: string; title: string; body: (count: number) => string; entityType: string };
  },
) {
  let employeesNotified = 0;
  for (const employee of pending) {
    if (!options.employeeCompanies.has(employee.company_id)) continue;
    await sendNotification({ userId: employee.user_id, ...options.employee });
    employeesNotified += 1;
  }

  const pendingByManager = new Map<string, number>();
  for (const employee of pending) {
    if (employee.reporting_manager_id && options.managerCompanies.has(employee.company_id)) {
      pendingByManager.set(employee.reporting_manager_id, (pendingByManager.get(employee.reporting_manager_id) ?? 0) + 1);
    }
  }
  const { data: managers } = pendingByManager.size
    ? await admin.from("employees").select("id, user_id").in("id", [...pendingByManager.keys()]).eq("status", "active")
    : { data: [] };
  let managersNotified = 0;
  for (const manager of (managers ?? []) as any[]) {
    if (!manager.user_id) continue;
    await sendNotification({
      userId: manager.user_id,
      type: options.manager.type,
      title: options.manager.title,
      body: options.manager.body(pendingByManager.get(manager.id) ?? 0),
      entityType: options.manager.entityType,
    });
    managersNotified += 1;
  }
  return { employeesNotified, managersNotified };
}
