import { ALL_PERMISSION_KEYS, MODULE_ACCESS, PERMISSION_GROUPS, type CapabilityKey, type ModuleAccessKey } from "./permissions";

/**
 * Module registry — the single source of truth for which product module owns
 * every page, API route, permission and capability. Packages (plans) will be
 * tied to these modules; navigation sections are generated from them.
 *
 * Every page.tsx / route.ts under src/app must match exactly one rule below.
 * `npm run check:modules` fails when a route is unassigned or a rule is dead.
 */
export type ModuleId =
  | "platform"
  | "hrms"
  | "payroll"
  | "time_reporting"
  | "operations"
  | "finance"
  | "insights"
  | "notifications"
  | "support";

export const MODULES: Record<ModuleId, { label: string; description: string; order: number }> = {
  platform: { label: "Platform", description: "Registration, authentication, plans, branding, permissions, approvals, dashboards, help and platform administration. Always on.", order: 0 },
  hrms: { label: "HRMS", description: "Departments, titles, employees, hierarchy, attendance, leave and holidays.", order: 1 },
  payroll: { label: "Payroll", description: "Salary setup, payroll calculation, payslips and salary payment.", order: 2 },
  time_reporting: { label: "Time Reporting", description: "Projects, timesheets and daily call reports (DCR).", order: 3 },
  operations: { label: "Operations", description: "Sales (leads, quotations, orders, invoices) and purchase (orders, invoices), customers and vendors.", order: 4 },
  finance: { label: "Finance", description: "Chart of accounts, expense management, payments, receipts, bank import and accounting.", order: 5 },
  insights: { label: "Insights", description: "Every report in one place; each report is owned by its functional module.", order: 6 },
  notifications: { label: "Notifications", description: "Notification and email configuration, in-app notifications and delivery logs.", order: 7 },
  support: { label: "Support", description: "Bug and enhancement tickets raised by users and managed by the platform admin. Available on every plan.", order: 8 },
};

export const MODULE_ORDER = (Object.keys(MODULES) as ModuleId[]).sort((a, b) => MODULES[a].order - MODULES[b].order);

export type RouteRule = {
  /** Route path; `[x]` matches any single segment. Matches that path and everything beneath it. */
  path: string;
  module: ModuleId;
  /** Functional area inside a module, e.g. Sales and Purchase inside Operations. */
  area?: "sales" | "purchase";
  /** Other modules that must also be enabled for this route to work. */
  requires?: ModuleId[];
  /** Match only this exact path, not its children. */
  exact?: boolean;
};

export const ROUTE_RULES: RouteRule[] = [
  // ───────────────────────────── Platform
  { path: "/", module: "platform", exact: true },
  ...["/pricing", "/about-us", "/contact-us", "/terms", "/privacy", "/login", "/forgot-password", "/reset-password", "/auth", "/register", "/health", "/help"]
    .map((path): RouteRule => ({ path, module: "platform" })),
  { path: "/app/dashboard", module: "platform" },
  { path: "/app/help", module: "platform" },
  { path: "/app/approvals", module: "platform" },
  { path: "/admin/dashboard", module: "platform" },
  { path: "/admin/profile", module: "platform" },
  { path: "/admin/branding", module: "platform" },
  { path: "/admin/permission-templates", module: "platform" },
  { path: "/admin/approvals", module: "platform" },
  { path: "/superadmin/dashboard", module: "platform" },
  { path: "/superadmin/companies", module: "platform" },
  { path: "/superadmin/plans", module: "platform" },
  { path: "/superadmin/coupons", module: "platform" },
  { path: "/superadmin/audit-log", module: "platform" },
  { path: "/api/auth", module: "platform" },
  { path: "/api/register", module: "platform" },
  { path: "/api/webhooks", module: "platform" },
  { path: "/api/health", module: "platform" },
  { path: "/api/app/approvals", module: "platform" },
  { path: "/api/admin/approvals", module: "platform" },
  { path: "/api/admin/companies", module: "platform" },
  { path: "/api/admin/plans", module: "platform" },
  { path: "/api/admin/permission-templates", module: "platform" },
  { path: "/api/superadmin/companies", module: "platform" },
  { path: "/api/superadmin/coupons", module: "platform" },

  // ───────────────────────────── HRMS
  { path: "/app/attendance", module: "hrms" },
  { path: "/app/leave", module: "hrms" },
  { path: "/app/directory", module: "hrms" },
  { path: "/app/profile", module: "hrms" },
  { path: "/app/reports/attendance", module: "hrms" },
  { path: "/app/reports/leave", module: "hrms" },
  { path: "/admin/employees", module: "hrms" },
  { path: "/admin/departments", module: "hrms" },
  { path: "/admin/titles", module: "hrms" },
  { path: "/admin/holiday-calendar", module: "hrms" },
  { path: "/admin/leave-types", module: "hrms" },
  { path: "/admin/approval-settings", module: "hrms" },
  { path: "/api/app/attendance", module: "hrms" },
  { path: "/api/app/leave", module: "hrms" },
  { path: "/api/app/directory", module: "hrms" },
  { path: "/api/admin/employees", module: "hrms" },
  { path: "/api/admin/holidays", module: "hrms" },

  // ───────────────────────────── Payroll (salary payment also needs Finance)
  { path: "/app/payroll", module: "payroll" },
  { path: "/payslip", module: "payroll" },
  { path: "/admin/payroll", module: "payroll" },
  { path: "/app/finance/salary", module: "payroll", requires: ["finance"] },
  { path: "/api/admin/payroll", module: "payroll" },
  { path: "/api/app/finance/salary", module: "payroll", requires: ["finance"] },

  // ───────────────────────────── Time Reporting
  { path: "/app/timesheet", module: "time_reporting" },
  { path: "/app/dcr", module: "time_reporting" },
  { path: "/app/reports/timesheets", module: "time_reporting" },
  { path: "/app/reports/dcr", module: "time_reporting" },
  { path: "/admin/projects", module: "time_reporting" },
  { path: "/api/app/timesheet", module: "time_reporting" },
  { path: "/api/app/dcr/create", module: "time_reporting" },
  { path: "/api/app/dcr/range", module: "time_reporting" },
  { path: "/api/app/dcr/[leadId]/interactions", module: "time_reporting" },
  { path: "/api/admin/projects", module: "time_reporting" },
  { path: "/api/cron/timesheet-reminders", module: "time_reporting", requires: ["notifications"] },
  { path: "/api/cron/dcr-reminders", module: "time_reporting", requires: ["notifications"] },

  // ───────────────────────────── Operations — Sales
  // Leads belong to Sales. The lead API still lives under /api/app/dcr and
  // serves both leads (here) and DCR interactions (Time Reporting above).
  { path: "/app/leads", module: "operations", area: "sales" },
  { path: "/app/dcr/bulk-upload", module: "operations", area: "sales" },
  { path: "/api/app/dcr", module: "operations", area: "sales" },
  { path: "/app/reports/follow-up", module: "operations", area: "sales" },
  { path: "/app/finance/quotations", module: "operations", area: "sales" },
  { path: "/app/finance/sales-orders", module: "operations", area: "sales" },
  { path: "/app/finance/invoices", module: "operations", area: "sales" },
  { path: "/app/finance/reports/invoices", module: "operations", area: "sales" },
  { path: "/print/delivery-challan", module: "operations", area: "sales" },
  { path: "/api/app/finance/quotations", module: "operations", area: "sales" },
  { path: "/api/app/finance/sales-orders", module: "operations", area: "sales" },
  { path: "/api/app/finance/invoices", module: "operations", area: "sales" },
  // ───────────────────────────── Operations — Purchase
  { path: "/app/finance/po", module: "operations", area: "purchase" },
  { path: "/app/finance/purchase-invoices", module: "operations", area: "purchase" },
  { path: "/app/finance/reports/purchases", module: "operations", area: "purchase" },
  { path: "/api/app/finance/po", module: "operations", area: "purchase" },
  { path: "/api/app/finance/purchase-invoices", module: "operations", area: "purchase" },
  // ───────────────────────────── Operations — masters
  { path: "/app/finance/customers", module: "operations" },
  { path: "/app/finance/vendors", module: "operations" },
  { path: "/api/app/finance/customers", module: "operations" },
  { path: "/api/app/finance/vendors", module: "operations" },

  // ───────────────────────────── Finance
  { path: "/app/finance", module: "finance", exact: true },
  { path: "/app/finance/payments", module: "finance" },
  { path: "/app/finance/receive-payments", module: "finance" },
  { path: "/app/finance/adhoc-entries", module: "finance" },
  { path: "/app/finance/bank-import", module: "finance" },
  { path: "/app/finance/expense-claims", module: "finance" },
  { path: "/app/finance/reports", module: "finance" },
  { path: "/app/expenses", module: "finance" },
  { path: "/admin/account-heads", module: "finance" },
  { path: "/admin/expense-categories", module: "finance" },
  { path: "/api/admin/account-heads", module: "finance" },
  { path: "/api/app/expenses", module: "finance" },
  { path: "/api/app/finance/expense-claims", module: "finance" },
  { path: "/api/app/finance/receive-payments", module: "finance" },
  { path: "/api/app/finance/receipts", module: "finance" },
  { path: "/api/app/finance/customer-advances", module: "finance" },
  { path: "/api/app/finance/bank-import", module: "finance" },
  { path: "/api/app/finance/ledger-entries", module: "finance" },
  // Payments made inside Operations documents are Finance actions.
  { path: "/api/app/finance/po/[id]/payment", module: "finance" },
  { path: "/api/app/finance/purchase-invoices/[id]/payment", module: "finance" },
  { path: "/api/app/finance/invoices/[id]/advance-payment", module: "finance" },

  // ───────────────────────────── Insights
  { path: "/app/reports", module: "insights", exact: true },
  { path: "/app/insights", module: "insights" },
  { path: "/admin/reports", module: "insights" },

  // ───────────────────────────── Notifications
  { path: "/app/notifications", module: "notifications" },
  { path: "/admin/notifications", module: "notifications" },
  { path: "/admin/notification-settings", module: "notifications" },
  { path: "/admin/email-settings", module: "notifications" },
  { path: "/superadmin/notifications", module: "notifications" },
  { path: "/api/notifications", module: "notifications" },
  { path: "/api/app/settings", module: "notifications" },
  { path: "/api/superadmin/notification-settings", module: "notifications" },

  // ───────────────────────────── Support (every plan)
  { path: "/app/support", module: "support" },
  { path: "/admin/support", module: "support" },
  { path: "/superadmin/support", module: "support" },
  { path: "/api/support", module: "support" },
  { path: "/api/superadmin/support", module: "support" },
];

function segments(path: string) {
  return path.split("?")[0].split("/").filter(Boolean);
}

function ruleMatches(rule: RouteRule, pathSegments: string[]) {
  const ruleSegments = segments(rule.path);
  if (rule.exact ? pathSegments.length !== ruleSegments.length : pathSegments.length < ruleSegments.length) return false;
  return ruleSegments.every((segment, index) => (/^\[.+\]$/.test(segment) ? true : segment === pathSegments[index]));
}

/** The most specific rule for a route path, or undefined if the route is unassigned. */
export function ruleForRoute(path: string): RouteRule | undefined {
  const pathSegments = segments(path);
  let best: RouteRule | undefined;
  for (const rule of ROUTE_RULES) {
    if (!ruleMatches(rule, pathSegments)) continue;
    if (!best || segments(rule.path).length > segments(best.path).length) best = rule;
  }
  return best;
}

export function moduleForRoute(path: string): ModuleId | undefined {
  return ruleForRoute(path)?.module;
}

type PermissionKey = (typeof PERMISSION_GROUPS)[number]["permissions"][number][0];

/** Owning module for every permission. The Record type makes this exhaustive at compile time. */
export const PERMISSION_MODULES: Record<PermissionKey, ModuleId> = {
  mark_attendance: "hrms",
  apply_leave: "hrms",
  approve_leave: "hrms",
  raise_expense: "finance",
  approve_expenses: "finance",
  pay_expenses: "finance",
  operations_vendors: "operations",
  operations_customers: "operations",
  operations_purchase_orders: "operations",
  operations_purchase_invoices: "operations",
  operations_sales_orders: "operations",
  operations_sales_invoices: "operations",
  edit_invoices: "operations",
  manage_leads: "operations",
  view_all_leads: "operations",
  sales_quotations: "operations",
  submit_dcr: "time_reporting",
  finance_make_payments: "finance",
  finance_receive_payments: "finance",
  finance_salary: "payroll",
  finance_adhoc_entries: "finance",
  finance_bank_import: "finance",
  finance_expense_claims: "finance",
  edit_transactions: "finance",
  view_finance_journal_report: "finance",
  view_finance_transaction_report: "finance",
  view_finance_balance_sheet: "finance",
  view_finance_invoice_report: "operations",
  view_finance_purchase_report: "operations",
  view_hierarchy_reports: "insights",
  view_attendance_reports: "hrms",
  view_leave_reports: "hrms",
  view_timesheet_reports: "time_reporting",
  view_payroll_reports: "payroll",
  view_dcr_reports: "time_reporting",
  view_follow_up_reports: "operations",
  submit_timesheet: "time_reporting",
};

/** Employee capability flags and the module each one belongs to. */
export const CAPABILITY_MODULES: Record<CapabilityKey, ModuleId> = {
  hr: "hrms",
  finance: "finance",
  operations: "operations",
  sales: "operations",
  software_engineer: "time_reporting",
  support: "support",
};

/**
 * Today's package keys (plan `feature_bundle`) and the modules each one
 * unlocks. This is the bridge Phase 2 replaces with one key per module.
 */
export const LEGACY_PACKAGE_KEY_MODULES: Record<string, ModuleId[]> = {
  hr: ["hrms"],
  expense: ["finance"],
  finance: ["finance", "operations"],
  timesheets: ["time_reporting"],
  dcr: ["time_reporting", "operations"],
  payroll: ["payroll"],
  custom_email_domain: ["notifications"],
};

export function moduleSection(module: ModuleId) {
  return MODULES[module].label;
}

/** Orders navigation sections by module order, keeping item order within a section. */
export function sortNavByModule<T extends { section?: string }>(items: T[]): T[] {
  const rank = (section?: string) => {
    const id = MODULE_ORDER.find((moduleId) => MODULES[moduleId].label === section);
    return id ? MODULES[id].order : MODULE_ORDER.length;
  };
  return items
    .map((item, index) => ({ item, index }))
    .sort((a, b) => rank(a.item.section) - rank(b.item.section) || a.index - b.index)
    .map(({ item }) => item);
}

/** The module each template access switch opens. */
export const MODULE_ACCESS_MODULES: Record<ModuleAccessKey, ModuleId> = {
  access_finance: "finance",
  access_operations: "operations",
  access_sales: "operations",
  access_time_reporting: "time_reporting",
};

/** What every signed-in user gets without any permission; templates list these as read-only. */
export const BASELINE_FEATURES: Partial<Record<ModuleId, string[]>> = {
  platform: ["Dashboard and My Tasks", "Help"],
  hrms: ["My profile", "Employee directory"],
  insights: ["All Reports (lists the reports you hold)"],
  notifications: ["Notification inbox"],
  support: ["Raise and track support tickets"],
};

/** Every module with the permissions it owns and its baseline features, for the template screen. */
export function permissionMatrix() {
  const labels = new Map<string, string>(
    PERMISSION_GROUPS.flatMap((group) => group.permissions.map(([key, label]) => [key, label] as [string, string])),
  );
  return MODULE_ORDER.map((id) => ({
    id,
    label: MODULES[id].label,
    description: MODULES[id].description,
    access: MODULE_ACCESS.filter((item) => MODULE_ACCESS_MODULES[item.key] === id).map(({ key, label }) => ({ key, label })),
    permissions: ALL_PERMISSION_KEYS.filter((key) => PERMISSION_MODULES[key] === id).map((key) => ({ key, label: labels.get(key) ?? key })),
    baseline: BASELINE_FEATURES[id] ?? [],
  })).filter((group) => group.access.length > 0 || group.permissions.length > 0 || group.baseline.length > 0);
}
