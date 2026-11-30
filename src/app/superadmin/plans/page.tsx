import { createClient, createAdminClient } from "@/lib/supabase/server";
import { draftFromBundle, planCatalog } from "@/lib/plans";
import { formatDate } from "@/lib/utils";
import { PlanConfigurator, type PlanRow } from "@/components/superadmin/PlanConfigurator";

export const revalidate = 0;

export default async function PlansPage() {
  const supabase = createClient();
  const admin = createAdminClient();
  const [plansResult, { data: companies }, { data: history }] = await Promise.all([
    supabase.from("subscription_plans").select("*").order("sort_order", { ascending: true }).order("offer_price", { ascending: true }),
    supabase.from("companies").select("plan_id, status"),
    admin.from("plan_change_log").select("id, plan_name, action, summary, affected_companies, changed_by_name, created_at").order("created_at", { ascending: false }).limit(20),
  ]);

  if (plansResult.error) {
    return (
      <div>
        <h1 className="text-2xl font-bold text-ink-900">Plan Configuration</h1>
        <p className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          Could not load the plans: {plansResult.error.message}. Run the 20261119_plan_configuration.sql migration first.
        </p>
      </div>
    );
  }

  const rows: PlanRow[] = (plansResult.data ?? []).map((plan) => {
    const draft = draftFromBundle(plan.feature_bundle);
    return {
      id: plan.id,
      name: plan.name,
      description: plan.description ?? "",
      offer_price: Number(plan.offer_price),
      original_price: Number(plan.original_price),
      is_active: plan.is_active,
      modules: [...draft.modules],
      excluded_features: [...draft.excludedFeatures],
      custom_email_domain: draft.customEmailDomain,
      activeCompanies: (companies ?? []).filter((company) => company.plan_id === plan.id && company.status === "active").length,
    };
  });

  return (
    <div>
      <h1 className="text-2xl font-bold text-ink-900">Plan Configuration</h1>
      <p className="mt-1 max-w-3xl text-sm text-ink-500">
        Decide what each package contains. Tick a module to include it, then untick individual features to leave them out of that plan.
        Platform, Insights, Notifications and Support are in every plan. Changes that take access away from companies already on a plan ask for confirmation first, and are recorded below.
      </p>

      <PlanConfigurator initialPlans={rows} catalog={planCatalog()} />

      <h2 className="mt-10 text-lg font-semibold text-ink-900">Change history</h2>
      {(history ?? []).length === 0 ? (
        <p className="mt-2 text-sm text-ink-500">No changes recorded yet.</p>
      ) : (
        <ul className="mt-3 divide-y divide-ink-100 rounded-xl border border-ink-100 bg-white text-sm">
          {(history as any[]).map((entry) => (
            <li key={entry.id} className="p-3">
              <div className="flex flex-wrap items-center gap-x-2 text-ink-800">
                <strong>{entry.plan_name}</strong>
                <span className="text-ink-500">{entry.summary}</span>
              </div>
              <p className="mt-0.5 text-xs text-ink-400">
                {formatDate(entry.created_at)} · {entry.changed_by_name ?? "Platform admin"}
                {entry.affected_companies > 0 ? ` · ${entry.affected_companies} active ${entry.affected_companies === 1 ? "company" : "companies"} on the plan` : ""}
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
