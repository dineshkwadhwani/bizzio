import {
  LayoutDashboard, Users, User, Building2, Tags, ShieldCheck, CalendarDays,
  Plane, Receipt, BookOpen, GitBranch, Image as ImageIcon, BarChart3, Mail
} from "lucide-react";
import { redirect } from "next/navigation";
import { DashboardShell, type DashboardIdentity, type NavItem } from "@/components/layout/DashboardShell";
import { createClient } from "@/lib/supabase/server";
import { moduleSection, sortNavByModule } from "@/lib/modules";
import { moduleEnabled, type ModuleKey } from "@/lib/permissions";

/** Admin screens that belong to a plan-specific module. Everything else is always shown. */
const ADMIN_NAV_MODULES: Record<string, ModuleKey> = {
  "/admin/employees": "hrms",
  "/admin/departments": "hrms",
  "/admin/titles": "hrms",
  "/admin/holiday-calendar": "hrms",
  "/admin/leave-types": "hrms",
  "/admin/approval-settings": "hrms",
  "/admin/projects": "time_reporting",
  "/admin/account-heads": "finance",
  "/admin/expense-categories": "expense",
};

const platform = moduleSection("platform");
const hrms = moduleSection("hrms");
const timeReporting = moduleSection("time_reporting");
const finance = moduleSection("finance");
const insights = moduleSection("insights");
const notifications = moduleSection("notifications");

const NAV: NavItem[] = [
  { href: "/admin/dashboard", label: "Dashboard", icon: "LayoutDashboard", section: platform },
  { href: "/admin/profile", label: "My Profile", icon: "User", section: platform },
  { href: "/admin/permission-templates", label: "Permission Templates", icon: "ShieldCheck", section: platform },
  { href: "/admin/branding", label: "Branding", icon: "ImageIcon", section: platform },
  { href: "/admin/approvals", label: "Approvals", icon: "CheckSquare", section: platform },
  { href: "/admin/employees", label: "Employees", icon: "Users", section: hrms },
  { href: "/admin/departments", label: "Departments", icon: "Building2", section: hrms },
  { href: "/admin/titles", label: "Titles", icon: "Tags", section: hrms },
  { href: "/admin/holiday-calendar", label: "Holiday Calendar", icon: "CalendarDays", section: hrms },
  { href: "/admin/leave-types", label: "Leave Types", icon: "Plane", section: hrms },
  { href: "/admin/approval-settings", label: "Approval Settings", icon: "GitBranch", section: hrms },
  { href: "/admin/projects", label: "Projects", icon: "BookOpen", section: timeReporting },
  { href: "/admin/account-heads", label: "Chart of Accounts", icon: "BookOpen", section: finance },
  { href: "/admin/expense-categories", label: "Expense Categories", icon: "Receipt", section: finance },
  { href: "/admin/reports", label: "Reports", icon: "BarChart3", section: insights },
  { href: "/admin/notification-settings", label: "Notification Settings", icon: "ScrollText", section: notifications },
  { href: "/admin/email-settings", label: "Email Settings", icon: "Mail", section: notifications },
  { href: "/admin/notifications", label: "Notifications", icon: "Bell", section: notifications },
  { href: "/admin/support", label: "Support", icon: "LifeBuoy", section: moduleSection("support") }
];

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const [{ data: profile }, { data: employee }] = await Promise.all([
    user ? supabase.from("users").select("role, company_id").eq("id", user.id).maybeSingle() : Promise.resolve({ data: null }),
    user ? supabase.from("employees").select("name, email").eq("user_id", user.id).maybeSingle() : Promise.resolve({ data: null })
  ]);
  const { data: companyPlan } = profile?.company_id
    ? await supabase.from("companies").select("status, subscription_plans(feature_bundle)").eq("id", profile.company_id).maybeSingle()
    : { data: null };
  if (user && companyPlan?.status !== "active") redirect("/login?company_inactive=1");
  const bundle = (companyPlan?.subscription_plans as { feature_bundle?: Record<string, boolean> } | null)?.feature_bundle ?? {};
  const customEmailEnabled = bundle.custom_email_domain === true;
  const planModules = (item: NavItem) => ADMIN_NAV_MODULES[item.href];
  const visibleNav = NAV.filter((item) => {
    if (item.href === "/admin/email-settings") return customEmailEnabled;
    const required = planModules(item);
    return !required || moduleEnabled(bundle, required);
  });
  const navItems = sortNavByModule([...(moduleEnabled(bundle, "payroll") ? [{ href: "/admin/payroll", label: "Configure Salary", icon: "Receipt", section: moduleSection("payroll") } as NavItem] : []), ...visibleNav]);
  const metadata = user?.user_metadata ?? {};
  const initialIdentity: DashboardIdentity | null = user ? {
    name: employee?.name ?? metadata.full_name ?? metadata.name ?? user.email ?? "User",
    email: employee?.email ?? user.email ?? "",
    role: profile?.role ?? "company_admin"
  } : null;

  return (
    <DashboardShell navItems={navItems} title="Company Admin" initialIdentity={initialIdentity}>
      {children}
    </DashboardShell>
  );
}
