import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/server";
import { authorizeCron, companyIdsWithModule, dispatchReminders } from "@/lib/cron";
import { companyIdsWithNotificationEnabled } from "@/lib/notifications";
import { istDate } from "@/lib/utils";

export const dynamic = "force-dynamic";

// Daily reminder for sales employees who have not logged a DCR interaction today.
// Runs only for companies whose admin switched the DCR reminders on in
// Notification Settings; everyone else sees the task in My Tasks instead.
export async function GET(request: Request) {
  const denied = authorizeCron(request);
  if (denied) return denied;

  const admin = createAdminClient();
  const moduleCompanies = await companyIdsWithModule(admin, "sales");
  const employeeCompanies = await companyIdsWithNotificationEnabled(admin, moduleCompanies, "dcr_daily_reminder");
  const managerCompanies = await companyIdsWithNotificationEnabled(admin, moduleCompanies, "dcr_manager_reminder");
  const companyIds = [...new Set([...employeeCompanies, ...managerCompanies])];
  if (!companyIds.length) return NextResponse.json({ ok: true, reminded: 0, skipped: "No company has DCR reminders switched on." });

  const today = istDate();
  const { data: employees } = await admin
    .from("employees")
    .select("id, user_id, company_id, reporting_manager_id")
    .in("company_id", companyIds)
    .eq("status", "active")
    .is("left_at", null)
    .eq("is_sales", true)
    .not("user_id", "is", null);
  const { data: interactions } = await admin
    .from("dcr_interactions")
    .select("employee_id")
    .in("company_id", companyIds)
    .gte("interaction_at", `${today}T00:00:00+05:30`)
    .lte("interaction_at", `${today}T23:59:59.999+05:30`);

  const logged = new Set((interactions ?? []).map((row: any) => row.employee_id));
  const pending = (employees ?? []).filter((employee: any) => !logged.has(employee.id)) as any[];

  const sent = await dispatchReminders(admin, pending, {
    employeeCompanies,
    managerCompanies,
    employee: { type: "dcr_daily_reminder", title: "DCR reminder", body: "You have not logged a daily DCR interaction today.", entityType: "dcr_lead" },
    manager: {
      type: "dcr_manager_reminder",
      title: "DCR reminder",
      body: (count) => count === 1 ? "A team member has not logged a daily DCR interaction today." : `${count} team members have not logged a daily DCR interaction today.`,
      entityType: "dcr_lead",
    },
  });

  return NextResponse.json({ ok: true, checkedAt: new Date().toISOString(), pending: pending.length, ...sent });
}
