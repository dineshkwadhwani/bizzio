import { formatDate, istDate } from "./utils";

export type MyTask = {
  id: "timesheet" | "dcr";
  title: string;
  detail: string;
  href: string;
  /** Due today or past due. */
  urgent: boolean;
};

export type MyTaskInput = {
  /** Today in India, YYYY-MM-DD. */
  today: string;
  canFillTimesheet: boolean;
  /** Status of this month's timesheet, or null/undefined when none exists yet. */
  timesheetStatus?: string | null;
  canFillDcr: boolean;
  dcrLoggedToday: boolean;
};

export function buildMyTasks(input: MyTaskInput): MyTask[] {
  const tasks: MyTask[] = [];
  const [year, month, day] = input.today.split("-").map(Number);

  // Only a draft (or missing) timesheet can still be submitted for the month.
  const timesheetOpen = !input.timesheetStatus || input.timesheetStatus === "draft";
  if (input.canFillTimesheet && timesheetOpen) {
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const monthLabel = new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(year, month - 1, 1)));
    tasks.push({
      id: "timesheet",
      title: `Submit your ${monthLabel} timesheet`,
      detail: day === lastDay ? "Due today" : `Due ${formatDate(new Date(Date.UTC(year, month - 1, lastDay, 12)))}`,
      href: "/app/timesheet",
      urgent: day === lastDay,
    });
  }

  if (input.canFillDcr && !input.dcrLoggedToday) {
    tasks.push({
      id: "dcr",
      title: "Log today's DCR interaction",
      detail: "No interaction logged yet today",
      href: "/app/dcr/create",
      urgent: false,
    });
  }

  return tasks;
}

/** Loads the data behind My Tasks for the signed-in employee. */
export async function loadMyTasks(
  supabase: any,
  employee: { id: string; company_id: string } | null,
  access: { canFillTimesheet: boolean; canFillDcr: boolean },
): Promise<MyTask[]> {
  if (!employee || (!access.canFillTimesheet && !access.canFillDcr)) return [];
  const today = istDate();
  const [year, month] = today.split("-").map(Number);

  const [timesheet, interaction] = await Promise.all([
    access.canFillTimesheet
      ? supabase.from("timesheets").select("status").eq("employee_id", employee.id).eq("month", month).eq("year", year).maybeSingle()
      : Promise.resolve({ data: null }),
    access.canFillDcr
      ? supabase
          .from("dcr_interactions")
          .select("id")
          .eq("employee_id", employee.id)
          .gte("interaction_at", `${today}T00:00:00+05:30`)
          .lte("interaction_at", `${today}T23:59:59.999+05:30`)
          .limit(1)
      : Promise.resolve({ data: [] }),
  ]);

  return buildMyTasks({
    today,
    canFillTimesheet: access.canFillTimesheet,
    timesheetStatus: timesheet.data?.status ?? null,
    canFillDcr: access.canFillDcr,
    dcrLoggedToday: (interaction.data ?? []).length > 0,
  });
}
