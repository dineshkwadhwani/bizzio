export type Toggles = Record<string, boolean | string[]>;

export type ModuleKey =
  | "hrms"
  | "time_reporting"
  | "expense"
  | "sales"
  | "operations"
  | "payroll"
  | "finance"
  | "travel_expenses";

/** The modules a plan can include. Platform, Insights, Notifications and Support are on for every plan. */
export const MODULE_KEYS: readonly ModuleKey[] = [
  "hrms",
  "time_reporting",
  "expense",
  "sales",
  "operations",
  "payroll",
  "finance",
  "travel_expenses",
];
export type CapabilityKey =
  "finance" | "operations" | "support" | "software_engineer" | "sales" | "hr";

export const PERMISSION_GROUPS = [
  {
    area: "HR & workflows",
    permissions: [
      ["mark_attendance", "Mark attendance"],
      ["apply_leave", "Apply for leave"],
      ["approve_leave", "Approve leave"],
      ["raise_expense", "Create expense claims"],
      ["approve_expenses", "Approve expense claims"],
      ["pay_expenses", "Mark expenses paid"],
    ],
  },
  {
    area: "Operations",
    permissions: [
      ["operations_vendors", "Vendors"],
      ["operations_customers", "Customers"],
      ["operations_purchase_orders", "Purchase orders"],
      ["operations_purchase_invoices", "Purchase invoices"],
      ["operations_sales_orders", "Sales orders"],
      ["operations_sales_invoices", "Sales invoices"],
      ["edit_invoices", "Edit invoices"],
    ],
  },
  {
    area: "Sales",
    permissions: [
      ["manage_leads", "Leads"],
      ["view_all_leads", "View all leads"],
      ["sales_quotations", "Quotations"],
      ["submit_dcr", "DCR"],
    ],
  },
  {
    area: "Finance",
    permissions: [
      ["finance_make_payments", "Make payments"],
      ["finance_receive_payments", "Receive payments"],
      ["finance_salary", "Pay salary"],
      ["finance_adhoc_entries", "Ad-hoc entries"],
      ["finance_bank_import", "Bank import"],
      ["finance_expense_claims", "Expense claims"],
      ["edit_transactions", "Edit transactions"],
    ],
  },
  {
    area: "Reports",
    permissions: [
      ["view_finance_journal_report", "Journal report"],
      ["view_finance_transaction_report", "Transaction report"],
      ["view_finance_balance_sheet", "Balance sheet"],
      ["view_finance_invoice_report", "Sales report"],
      ["view_finance_purchase_report", "Purchase report"],
      ["view_hierarchy_reports", "Company Dashboard"],
      ["view_attendance_reports", "Attendance reports"],
      ["view_leave_reports", "Leave reports"],
      ["view_timesheet_reports", "Timesheet reports"],
      ["view_payroll_reports", "Payroll reports"],
      ["view_dcr_reports", "DCR reports"],
      ["view_follow_up_reports", "Pipeline reports"],
    ],
  },
  {
    area: "Time",
    permissions: [["submit_timesheet", "Submit timesheets"]],
  },
] as const;

export const ALL_PERMISSION_KEYS = PERMISSION_GROUPS.flatMap((group) =>
  group.permissions.map(([key]) => key),
);

/**
 * Per-module switches in a Permission Template. They replace the capability
 * checkboxes that used to be set on each employee: a title's template decides
 * which modules its people can use. The database copies them onto the matching
 * `employees.is_*` columns (see 20261117_template_module_access.sql) because
 * SQL functions read those columns.
 */
export const MODULE_ACCESS = [
  { key: "access_finance", column: "is_finance", label: "Can use Finance" },
  { key: "access_operations", column: "is_operations", label: "Can use Operations (customers, vendors, purchase and sales documents)" },
  { key: "access_sales", column: "is_sales", label: "Can use Sales (quotations, leads and DCR)" },
  { key: "access_time_reporting", column: "is_software_engineer", label: "Can log timesheets" },
  // No employee column: the guards read these two straight from the template.
  { key: "access_expense", column: null, label: "Can process expense claims (review, approve and pay)" },
  { key: "access_payroll", column: null, label: "Can run payroll (salary payments)" },
] as const;
export type ModuleAccessKey = (typeof MODULE_ACCESS)[number]["key"];

export function completePermissionSet(
  toggles: Record<string, boolean> | null | undefined,
) {
  const completed: Record<string, boolean> = {};
  for (const key of ALL_PERMISSION_KEYS)
    completed[key] = toggles?.[key] === true;
  for (const { key } of MODULE_ACCESS) completed[key] = toggles?.[key] === true;
  // Leave reports are available to employees by default, while remaining
  // configurable in permission templates (an explicit false still disables it).
  if (toggles?.view_leave_reports === undefined)
    completed.view_leave_reports = true;
  if (toggles?.view_payroll_reports === undefined)
    completed.view_payroll_reports = true;
  const cleaned = { ...(toggles ?? {}) };
  delete cleaned.capability_hr;
  delete cleaned.capability_finance;
  delete cleaned.capability_software_engineer;
  delete cleaned.capability_sales;
  for (const key of [
    "finance_vendors",
    "finance_customers",
    "manage_vendors",
    "manage_customers",
    "finance_purchase_cycle",
    "purchase_cycle",
    "create_po",
    "finance_sales_cycle",
    "sales_cycle",
    "create_so",
    "generate_invoice",
    "finance_reports",
    "approve_pay_expenses",
    // Retired: nothing ever checked these, so they could not grant anything.
    "support_access",
    "finance_journal_entries",
    "record_other_income",
  ])
    delete cleaned[key];
  return { ...completed, ...cleaned };
}

export function hasCapability(
  employee: Record<string, any> | null | undefined,
  capability: CapabilityKey,
) {
  if (!employee) return false;
  if (capability === "finance") return employee.is_finance === true;
  if (capability === "operations") return employee.is_operations === true;
  if (capability === "support") return employee.is_support === true;
  if (capability === "software_engineer")
    return employee.is_software_engineer === true;
  if (capability === "sales") return employee.is_sales === true;
  return employee.is_hr === true;
}

export function hasPermission(
  toggles: Toggles | null | undefined,
  permission: string,
) {
  return toggles?.[permission] === true;
}

/** CEOs have full report visibility when their company has Finance enabled. */
export function hasFinanceReportPermission(
  employee: Record<string, any> | null | undefined,
  toggles: Toggles | null | undefined,
  permission: string,
) {
  return (
    employee?.hierarchy_role === "ceo" || hasPermission(toggles, permission)
  );
}

/**
 * Keys that plans used before one key per module existed. A plan bundle that
 * has not been migrated keeps working: `operations` and `finance` were one
 * `finance` switch, `sales` was `dcr`, and so on.
 */
const LEGACY_BUNDLE_KEYS: Record<ModuleKey, string | null> = {
  hrms: "hr",
  time_reporting: "timesheets",
  expense: "expense",
  sales: "dcr",
  operations: "finance",
  payroll: "payroll",
  finance: "finance",
  travel_expenses: null,
};

export function moduleEnabled(
  featureBundle: Record<string, any> | null | undefined,
  module: ModuleKey,
) {
  // Empty or missing bundles are not a valid package configuration. Fail closed
  // until an administrator assigns a package explicitly.
  if (!featureBundle || Object.keys(featureBundle).length === 0) return false;
  if (module in featureBundle) return featureBundle[module] === true;
  const legacyKey = LEGACY_BUNDLE_KEYS[module];
  return legacyKey ? featureBundle[legacyKey] === true : false;
}

/** Merges a Permission Template's toggles with an employee's individual overrides. */
export function effectiveToggles(
  templateToggles: Toggles | null | undefined,
  overrides: Toggles | null | undefined,
): Toggles {
  const merged = { ...(templateToggles ?? {}), ...(overrides ?? {}) };
  if (merged.view_leave_reports === undefined) merged.view_leave_reports = true;
  if (merged.view_payroll_reports === undefined)
    merged.view_payroll_reports = true;
  return merged;
}
