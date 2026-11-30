import { createClient } from "@/lib/supabase/server";
import { moduleEnabled, type ModuleKey } from "@/lib/permissions";
import { MODULES } from "@/lib/modules";

/**
 * Server-side gate for screens that belong to a plan-specific module, so a
 * hidden menu item cannot be reached by typing the address. The SuperAdmin
 * (support mode) is never blocked.
 */
export async function ModuleGate({ module, children }: { module: ModuleKey; children: React.ReactNode }) {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: profile } = user
    ? await supabase.from("users").select("role, company_id").eq("id", user.id).maybeSingle()
    : { data: null };
  if (profile?.role === "superadmin") return <>{children}</>;

  const { data: company } = profile?.company_id
    ? await supabase.from("companies").select("subscription_plans(feature_bundle)").eq("id", profile.company_id).maybeSingle()
    : { data: null };
  const plan = Array.isArray((company as any)?.subscription_plans) ? (company as any).subscription_plans[0] : (company as any)?.subscription_plans;
  if (moduleEnabled((plan?.feature_bundle ?? {}) as Record<string, any>, module)) return <>{children}</>;

  return (
    <div className="card max-w-xl p-6 text-sm text-ink-600">
      <h1 className="text-lg font-semibold text-ink-900">{MODULES[module].label} is not part of your plan</h1>
      <p className="mt-2">Upgrade your plan to use this module. Your existing data is kept.</p>
    </div>
  );
}
