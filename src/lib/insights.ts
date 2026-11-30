import type { ModuleId } from "./modules";
import {
  hasFinanceReportPermission,
  hasPermission,
  moduleEnabled,
  type ModuleKey,
  type Toggles,
} from "./permissions";

/**
 * Every report in the product. Each report is owned by its functional module
 * (so packaging follows the owner) and is also listed in Insights.
 */
export type InsightReport = {
  href: string;
  label: string;
  description: string;
  module: ModuleId;
  icon: "BarChart3" | "FileText";
  /** The user needs at least one of these permissions. */
  permissions: string[];
  /** Plan feature key that must be enabled today (replaced by module keys in Phase 2). */
  feature?: ModuleKey;
  /** Governed by the Finance report rules: Finance capability, report override, CEO shortcut. */
  financeReport?: boolean;
  /** Owned by Operations: Operations (or Finance) access plus the report permission; CEO shortcut. */
  operationsReport?: boolean;
};

export const INSIGHT_REPORTS: InsightReport[] = [
  { href: "/app/reports", label: "Company Dashboard", description: "Today's attendance, leave, timesheet and DCR summary for your hierarchy.", module: "insights", icon: "BarChart3", permissions: ["view_hierarchy_reports"] },
  { href: "/app/reports/attendance", label: "Attendance Report", description: "Attendance by employee and date.", module: "hrms", icon: "FileText", permissions: ["view_attendance_reports"] },
  { href: "/app/reports/leave", label: "Leave Report", description: "Leave balances and history.", module: "hrms", icon: "FileText", permissions: ["view_leave_reports"] },
  { href: "/app/reports/timesheets", label: "Timesheet Report", description: "Monthly timesheets by employee.", module: "time_reporting", icon: "FileText", permissions: ["view_timesheet_reports"], feature: "time_reporting" },
  { href: "/app/reports/dcr", label: "DCR Report", description: "Daily call report activity by employee.", module: "sales", icon: "FileText", permissions: ["view_dcr_reports"], feature: "sales" },
  { href: "/app/reports/follow-up", label: "Pipeline Report", description: "Lead follow-ups and sales pipeline status.", module: "sales", icon: "BarChart3", permissions: ["view_follow_up_reports", "view_dcr_reports"], feature: "sales" },
  { href: "/app/payroll", label: "Salary Report", description: "Monthly salary calculation and payslips.", module: "payroll", icon: "FileText", permissions: ["view_payroll_reports"], feature: "payroll" },
  { href: "/app/finance/reports/journal", label: "Journal Report", description: "Journal entries and balances.", module: "finance", icon: "FileText", permissions: ["view_finance_journal_report"], financeReport: true },
  { href: "/app/finance/reports/transactions", label: "Transaction Report", description: "Business transactions grouped from the ledger.", module: "finance", icon: "FileText", permissions: ["view_finance_transaction_report"], financeReport: true },
  { href: "/app/finance/reports/balance-sheet", label: "Balance Sheet", description: "Assets, liabilities and equity.", module: "finance", icon: "FileText", permissions: ["view_finance_balance_sheet"], financeReport: true },
  { href: "/app/finance/reports/invoices", label: "Sales Report", description: "Sales invoices and settlement status.", module: "operations", icon: "FileText", permissions: ["view_finance_invoice_report"], operationsReport: true },
  { href: "/app/finance/reports/purchases", label: "Purchase Report", description: "Purchase invoices and payment status.", module: "operations", icon: "FileText", permissions: ["view_finance_purchase_report"], operationsReport: true },
];

export type InsightContext = {
  employee: Record<string, any> | null;
  toggles: Toggles;
  featureBundle: Record<string, any>;
  canFinance: boolean;
  /** Operations module on, and the employee has Operations (or Finance) access. */
  canOperationsReports: boolean;
  financeReportsEnabled: boolean;
};

export function canViewInsight(report: InsightReport, context: InsightContext) {
  if (report.feature && !moduleEnabled(context.featureBundle, report.feature)) return false;
  if (report.operationsReport) {
    if (!context.canOperationsReports) return false;
    return hasFinanceReportPermission(context.employee, context.toggles, report.permissions[0]);
  }
  if (report.financeReport) {
    if (!context.canFinance || !context.financeReportsEnabled) return false;
    return hasFinanceReportPermission(context.employee, context.toggles, report.permissions[0]);
  }
  return report.permissions.some((permission) => hasPermission(context.toggles, permission));
}

export function visibleInsightReports(context: InsightContext) {
  return INSIGHT_REPORTS.filter((report) => canViewInsight(report, context));
}
