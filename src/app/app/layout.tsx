import {
  LayoutDashboard,
  Clock,
  Users,
  User,
  Plane,
  FileText,
  PhoneCall,
  ReceiptText,
  CheckSquare,
  Landmark,
  BarChart3,
} from "lucide-react";
import { redirect } from "next/navigation";
import {
  DashboardShell,
  type DashboardIdentity,
  type NavItem,
} from "@/components/layout/DashboardShell";
import { createClient, createAdminClient } from "@/lib/supabase/server";
import {
  effectiveToggles,
  hasCapability,
  hasFinanceReportPermission,
  hasPermission,
  moduleEnabled,
} from "@/lib/permissions";
import { MissingDocumentsModal } from "@/components/app/MissingDocumentsModal";
import { visibleInsightReports } from "@/lib/insights";
import { moduleSection, sortNavByModule } from "@/lib/modules";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function EmployeeAppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { data: employee } = await supabase
    .from("employees")
    .select(
      "*, permission_templates(toggles), titles(default_permission_template_id)",
    )
    .eq("user_id", user?.id)
    .single();
  const { data: profile } = user
    ? await supabase
        .from("users")
        .select("role")
        .eq("id", user.id)
        .maybeSingle()
    : { data: null };
  const metadata = user?.user_metadata ?? {};
  const initialIdentity: DashboardIdentity | null = user
    ? {
        name:
          employee?.name ??
          metadata.full_name ??
          metadata.name ??
          user.email ??
          "User",
        email: employee?.email ?? user.email ?? "",
        role: profile?.role ?? "employee",
      }
    : null;

  const employeeTemplate = Array.isArray(
    (employee as any)?.permission_templates,
  )
    ? (employee as any).permission_templates[0]
    : (employee as any)?.permission_templates;
  const title = Array.isArray((employee as any)?.titles)
    ? (employee as any).titles[0]
    : (employee as any)?.titles;
  const titleTemplateId = title?.default_permission_template_id;
  const { data: titleTemplate } =
    employee && titleTemplateId
      ? await supabase
          .from("permission_templates")
          .select("toggles")
          .eq("id", titleTemplateId)
          .maybeSingle()
      : { data: null };
  const toggles = effectiveToggles(
    titleTemplate?.toggles ?? employeeTemplate?.toggles,
    employee?.permission_overrides,
  );
  const { data: company } = employee
    ? await supabase
        .from("companies")
        .select("plan_id, status")
        .eq("id", employee.company_id)
        .maybeSingle()
    : { data: null };
  if (user && company?.status !== "active") redirect("/login?company_inactive=1");
  const { data: plan } = company?.plan_id
    ? await supabase
        .from("subscription_plans")
        .select("feature_bundle, is_active")
        .eq("id", company.plan_id)
        .maybeSingle()
    : { data: null };
  const featureBundle = plan?.is_active
    ? ((plan?.feature_bundle ?? {}) as Record<string, any>)
    : {};
  const canFinance =
    moduleEnabled(featureBundle, "finance") &&
    hasCapability(employee, "finance");
  const canOperations =
    moduleEnabled(featureBundle, "operations") &&
    hasCapability(employee, "operations");
  const canSales =
    moduleEnabled(featureBundle, "operations") && hasCapability(employee, "sales");
  const { data: financeReportsOverride } = employee
    ? await supabase
        .from("company_feature_overrides")
        .select("enabled")
        .eq("company_id", employee.company_id)
        .eq("feature_key", "finance_reports")
        .maybeSingle()
    : { data: null };
  const financeReportsEnabled = financeReportsOverride?.enabled ?? true;
  const { data: salesCycleOverride } = employee
    ? await supabase
        .from("company_feature_overrides")
        .select("enabled")
        .eq("company_id", employee.company_id)
        .eq("feature_key", "sales_cycle")
        .maybeSingle()
    : { data: null };
  const salesCycleEnabled = salesCycleOverride?.enabled ?? true;
  const { data: purchaseCycleOverride } = employee
    ? await supabase
        .from("company_feature_overrides")
        .select("enabled")
        .eq("company_id", employee.company_id)
        .eq("feature_key", "purchase_cycle")
        .maybeSingle()
    : { data: null };
  const purchaseCycleEnabled = purchaseCycleOverride?.enabled ?? true;
  const { data: documents } = employee
    ? await createAdminClient()
        .from("employee_documents")
        .select("document_type")
        .eq("employee_id", employee.id)
    : { data: [] as { document_type: string }[] };
  const uploadedTypes = new Set(
    (documents ?? []).map(
      (document: { document_type: string }) => document.document_type,
    ),
  );
  const missingDocuments = [
    !uploadedTypes.has("aadhar") ? "Aadhaar Card" : null,
    !uploadedTypes.has("pan") ? "PAN Card" : null,
  ].filter((document): document is string => Boolean(document));

  const nav: NavItem[] = [
    {
      href: "/app/dashboard",
      label: "Dashboard",
      icon: "LayoutDashboard",
      section: moduleSection("platform"),
    },
    {
      href: "/app/profile",
      label: "My Profile",
      icon: "User",
      section: moduleSection("hrms"),
    },
    ...(moduleEnabled(featureBundle, "hrms")
      ? [
          { href: "/app/attendance", label: "Attendance", icon: "Clock" as const, section: moduleSection("hrms") },
          { href: "/app/directory", label: "Directory", icon: "Users" as const, section: moduleSection("hrms") },
        ]
      : []),
  ];
  if (moduleEnabled(featureBundle, "hrms") && hasPermission(toggles, "apply_leave"))
    nav.push({
      href: "/app/leave",
      label: "Leave",
      icon: "Plane",
      section: moduleSection("hrms"),
    });

  if (
    moduleEnabled(featureBundle, "time_reporting") &&
    hasCapability(employee, "software_engineer") &&
    hasPermission(toggles, "submit_timesheet")
  ) {
    nav.push({
      href: "/app/timesheet",
      label: "Timesheet",
      icon: "FileText",
      section: moduleSection("time_reporting"),
    });
  }
  if (
    moduleEnabled(featureBundle, "sales") &&
    hasCapability(employee, "sales") &&
    (hasPermission(toggles, "manage_leads") || hasPermission(toggles, "submit_dcr"))
  ) {
    if (hasPermission(toggles, "manage_leads")) nav.push({ href: "/app/leads", label: "Leads", icon: "Users", section: moduleSection("sales") });
    if (hasPermission(toggles, "submit_dcr")) nav.push({ href: "/app/dcr/create", label: "DCR", icon: "PhoneCall", section: moduleSection("sales") });
  }
  const canApprove =
    ["manager", "director"].includes(employee?.hierarchy_role ?? "") &&
    (hasPermission(toggles, "approve_leave") ||
      hasPermission(toggles, "approve_expenses"));
  if (canApprove)
    nav.push({
      href: "/app/approvals",
      label: "Approvals",
      icon: "CheckSquare",
      section: moduleSection("platform"),
    });
  if (canSales && hasPermission(toggles, "sales_quotations")) {
    nav.push({
      href: "/app/finance/quotations",
      label: "Quotations",
      icon: "FileText",
      section: moduleSection("operations"),
    });
  }
  if (canOperations) {
    if (hasPermission(toggles, "operations_vendors"))
      nav.push({
        href: "/app/finance/vendors",
        label: "Vendors",
        icon: "Landmark",
        section: "Operations",
      });
    if (hasPermission(toggles, "operations_customers"))
      nav.push({
        href: "/app/finance/customers",
        label: "Customers",
        icon: "Landmark",
        section: "Operations",
      });
    if (
      salesCycleEnabled &&
      hasPermission(toggles, "operations_sales_orders")
    ) {
      nav.push({
        href: "/app/finance/sales-orders",
        label: "Sales Orders",
        icon: "FileText",
        section: "Operations",
      });
    }
    if (
      salesCycleEnabled &&
      hasPermission(toggles, "operations_sales_invoices")
    ) {
      nav.push({
        href: "/app/finance/invoices",
        label: "Sales Invoices",
        icon: "FileText",
        section: "Operations",
      });
    }
    if (
      purchaseCycleEnabled &&
      hasPermission(toggles, "operations_purchase_orders")
    ) {
      nav.push({
        href: "/app/finance/po",
        label: "Purchase Orders",
        icon: "FileText",
        section: "Operations",
      });
    }
    if (
      purchaseCycleEnabled &&
      hasPermission(toggles, "operations_purchase_invoices")
    ) {
      nav.push({
        href: "/app/finance/purchase-invoices",
        label: "Purchase Invoices",
        icon: "FileText",
        section: "Operations",
      });
    }
  }
  // Payments on invoices, purchase orders and bills belong to Operations;
  // salary to Payroll; claim processing to Expense. Finance owns the rest.
  const canPayments =
    (moduleEnabled(featureBundle, "operations") ||
      moduleEnabled(featureBundle, "finance")) &&
    (hasCapability(employee, "operations") || hasCapability(employee, "finance"));
  const canPayroll =
    moduleEnabled(featureBundle, "payroll") &&
    (hasCapability(employee, "finance") || toggles.access_payroll === true);
  const canProcessExpenses =
    moduleEnabled(featureBundle, "expense") &&
    (hasCapability(employee, "finance") || toggles.access_expense === true);
  if (canPayments) {
    if (hasPermission(toggles, "finance_make_payments"))
      nav.push({
        href: "/app/finance/payments",
        label: "Make Payments",
        icon: "CreditCard",
        section: moduleSection("operations"),
      });
    if (hasPermission(toggles, "finance_receive_payments"))
      nav.push({
        href: "/app/finance/receive-payments",
        label: "Receive Payments",
        icon: "CreditCard",
        section: moduleSection("operations"),
      });
  }
  if (canPayroll && hasPermission(toggles, "finance_salary"))
    nav.push({
      href: "/app/finance/salary",
      label: "Salary",
      icon: "Landmark",
      section: moduleSection("payroll"),
    });
  if (canFinance) {
    if (hasPermission(toggles, "finance_adhoc_entries"))
      nav.push({
        href: "/app/finance/adhoc-entries",
        label: "Ad-hoc Entries",
        icon: "Landmark",
        section: moduleSection("finance"),
      });
    if (hasPermission(toggles, "finance_bank_import"))
      nav.push({
        href: "/app/finance/bank-import",
        label: "Bank Import",
        icon: "Landmark",
        section: moduleSection("finance"),
      });
  }
  const canReviewHierarchyClaims = ["manager", "director", "ceo"].includes(
    employee?.hierarchy_role ?? "",
  );
  if (
    moduleEnabled(featureBundle, "expense") &&
    ((canProcessExpenses &&
      (hasPermission(toggles, "finance_expense_claims") ||
        hasPermission(toggles, "raise_expense"))) ||
      canReviewHierarchyClaims)
  ) {
    nav.push({
      href: "/app/finance/expense-claims",
      label: "Expense Claims",
      icon: "ReceiptText",
      section: moduleSection("expense"),
    });
  }
  if (moduleEnabled(featureBundle, "expense"))
    nav.push({
      href: "/app/expenses",
      label: "Expenses",
      icon: "ReceiptText",
      section: moduleSection("expense"),
    });
  for (const report of visibleInsightReports({
    employee,
    toggles,
    featureBundle,
    canFinance,
    canOperationsReports:
      moduleEnabled(featureBundle, "operations") &&
      (hasCapability(employee, "operations") ||
        hasCapability(employee, "finance")),
    financeReportsEnabled,
  })) {
    nav.push({
      href: report.href,
      label: report.label,
      icon: report.icon,
      section: moduleSection("insights"),
    });
  }
  const insightItems = nav
    .filter((item) => item.section === moduleSection("insights"))
    .sort((a, b) => {
      if (a.label === "Company Dashboard") return -1;
      if (b.label === "Company Dashboard") return 1;
      return a.label.localeCompare(b.label);
    });
  const firstInsightIndex = nav.findIndex(
    (item) => item.section === moduleSection("insights"),
  );
  if (firstInsightIndex >= 0) {
    nav.splice(firstInsightIndex, insightItems.length, ...insightItems);
    nav.splice(firstInsightIndex + (insightItems[0]?.label === "Company Dashboard" ? 1 : 0), 0, {
      href: "/app/insights",
      label: "All Reports",
      icon: "BarChart3",
      section: moduleSection("insights"),
    });
  }

  nav.push(
    {
      href: "/app/notifications",
      label: "Notifications",
      icon: "Bell",
      section: moduleSection("notifications"),
    },
    {
      href: "/app/support",
      label: "Support",
      icon: "LifeBuoy",
      section: moduleSection("support"),
    },
  );
  const orderedNav = sortNavByModule(nav);

  return (
    <DashboardShell
      navItems={orderedNav}
      title="My Workspace"
      initialIdentity={initialIdentity}
    >
      {children}
      <MissingDocumentsModal missing={missingDocuments} />
    </DashboardShell>
  );
}
