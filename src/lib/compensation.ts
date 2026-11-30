import type { SupabaseClient } from "@supabase/supabase-js";

/** Salary and bank details live in `employee_compensation`, not on the employee record, so colleagues cannot read them. */
export const COMPENSATION_FIELDS = [
  "payable_salary",
  "bank_account_no",
  "bank_ifsc",
  "bank_name",
  "salary_basic",
  "salary_hra",
  "salary_bonus",
  "salary_special_allowance",
  "salary_other_allowance",
  "salary_tax_deduction",
  "salary_professional_tax",
  "salary_other_deductions",
  "salary_tds",
] as const;

export type CompensationField = (typeof COMPENSATION_FIELDS)[number];

/** Separates the salary and bank fields from the rest of an employee payload. */
export function splitCompensation<T extends Record<string, any>>(input: T) {
  const compensation: Record<string, any> = {};
  const rest: Record<string, any> = { ...input };
  for (const field of COMPENSATION_FIELDS) {
    if (field in rest) {
      compensation[field] = rest[field];
      delete rest[field];
    }
  }
  return { rest: rest as Omit<T, CompensationField>, compensation };
}

/** Saves compensation for an employee. Use the service-role client; only the server writes these. */
export async function saveCompensation(admin: SupabaseClient, companyId: string, employeeId: string, values: Record<string, any>) {
  if (Object.keys(values).length === 0) return null;
  const { error } = await admin
    .from("employee_compensation")
    .upsert({ employee_id: employeeId, company_id: companyId, ...values, updated_at: new Date().toISOString() }, { onConflict: "employee_id" });
  return error;
}

/** Compensation rows keyed by employee id. Row-level security decides which ones the caller may see. */
export async function loadCompensation(supabase: SupabaseClient, employeeIds: string[]) {
  const map = new Map<string, Record<string, any>>();
  if (employeeIds.length === 0) return map;
  const { data } = await supabase.from("employee_compensation").select(["employee_id", ...COMPENSATION_FIELDS].join(", ")).in("employee_id", employeeIds);
  for (const row of (data ?? []) as unknown as Record<string, any>[]) map.set(row.employee_id, row);
  return map;
}
