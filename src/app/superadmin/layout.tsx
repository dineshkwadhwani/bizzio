import { LayoutDashboard, Building2, CreditCard, ScrollText } from "lucide-react";
import { DashboardShell, type DashboardIdentity, type NavItem } from "@/components/layout/DashboardShell";
import { createClient } from "@/lib/supabase/server";
import { moduleSection } from "@/lib/modules";

const platform = moduleSection("platform");

const NAV: NavItem[] = [
  { href: "/superadmin/dashboard", label: "Dashboard", icon: "LayoutDashboard", section: platform },
  { href: "/superadmin/companies", label: "Companies", icon: "Building2", section: platform },
  { href: "/superadmin/plans", label: "Plans", icon: "CreditCard", section: platform },
  { href: "/superadmin/coupons", label: "Coupons", icon: "Tags", section: platform },
  { href: "/superadmin/audit-log", label: "Audit Log", icon: "ScrollText", section: platform },
  { href: "/superadmin/notifications", label: "Notifications", icon: "Bell", section: moduleSection("notifications") },
  { href: "/superadmin/support", label: "Support Tickets", icon: "LifeBuoy", section: moduleSection("support") }
];

export default async function SuperAdminLayout({ children }: { children: React.ReactNode }) {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: profile } = user
    ? await supabase.from("users").select("role").eq("id", user.id).maybeSingle()
    : { data: null };
  const metadata = user?.user_metadata ?? {};
  const initialIdentity: DashboardIdentity | null = user ? {
    name: metadata.full_name ?? metadata.name ?? user.email ?? "User",
    email: user.email ?? "",
    role: profile?.role ?? "superadmin"
  } : null;

  return (
    <DashboardShell navItems={NAV} title="SuperAdmin" initialIdentity={initialIdentity}>
      {children}
    </DashboardShell>
  );
}
