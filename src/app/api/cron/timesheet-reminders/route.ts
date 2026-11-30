import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/server";
import { authorizeCron, companyIdsWithModule, dispatchReminders } from "@/lib/cron";
import { companyIdsWithNotificationEnabled } from "@/lib/notifications";
import { istDate } from "@/lib/utils";

export const dynamic = "force-dynamic";

// Month-end reminder (employee, copied to manager) for timesheets not yet submitted.
// Runs only for companies whose admin switched the timesheet reminders on in
// Notification Settings; everyone else sees the task in My Tasks instead.
export async function GET(request: Request) {
  const denied = authorizeCron(request);
  if (denied) return denied;

  const [year, month, day] = istDate().split("-").map(Number);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (day !== lastDay) return NextResponse.json({ ok: true, reminded: 0, skipped: "Reminders run on the last day of the month." });

  const admin = createAdminClient();
  const moduleCompanies = await companyIdsWithModule(admin, "time_reporting");
  const employeeCompanies = await companyIdsWithNotificationEnabled(admin, moduleCompanies, "timesheet_month_end_reminder");
  const managerCompanies = await companyIdsWithNotificationEnabled(admin, moduleCompanies, "timesheet_manager_reminder");
  const companyIds = [...new Set([...employeeCompanies, ...managerCompanies])];
  if (!companyIds.length) return NextResponse.json({ ok: true, reminded: 0, skipped: "No company has timesheet reminders switched on." });

  const { data: employees } = await admin
    .from("employees")
    .select("id, user_id, company_id, reporting_manager_id")
    .in("company_id", companyIds)
    .eq("status", "active")
    .is("left_at", null)
    .eq("is_software_engineer", true)
    .not("user_id", "is", null);
  const { data: filed } = await admin
    .from("timesheets")
    .select("employee_id")
    .in("company_id", companyIds)
    .eq("month", month)
    .eq("year", year)
    .in("status", ["submitted", "approved"]);

  const submitted = new Set((filed ?? []).map((row: any) => row.employee_id));
  const pending = (employees ?? []).filter((employee: any) => !submitted.has(employee.id)) as any[];

  const sent = await dispatchReminders(admin, pending, {
    employeeCompanies,
    managerCompanies,
    employee: { type: "timesheet_month_end_reminder", title: "Timesheet reminder", body: "Your monthly timesheet is still pending submission.", entityType: "timesheet" },
    manager: {
      type: "timesheet_manager_reminder",
      title: "Team timesheet reminder",
      body: (count) => count === 1 ? "A team member’s monthly timesheet is still pending submission." : `${count} team members’ monthly timesheets are still pending submission.`,
      entityType: "timesheet",
    },
  });

  return NextResponse.json({ ok: true, checkedAt: new Date().toISOString(), pending: pending.length, ...sent });
}
