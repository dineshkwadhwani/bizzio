"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Lock, Plus } from "lucide-react";
import { cn } from "@/lib/utils";

type CatalogModule = {
  id: string;
  label: string;
  description: string;
  sellable: boolean;
  features: { key: string; label: string }[];
  baseline: string[];
};

export type PlanRow = {
  id: string | null;
  name: string;
  description: string;
  offer_price: number;
  original_price: number;
  is_active: boolean;
  modules: string[];
  excluded_features: string[];
  custom_email_domain: boolean;
  activeCompanies: number;
};

type Impact = { planName: string; companies: number; modulesLost: string[]; featuresLost: string[]; emailDomainLost: boolean; deactivated: boolean };

const sameRow = (a: PlanRow, b: PlanRow) =>
  JSON.stringify({ ...a, modules: [...a.modules].sort(), excluded_features: [...a.excluded_features].sort() }) ===
  JSON.stringify({ ...b, modules: [...b.modules].sort(), excluded_features: [...b.excluded_features].sort() });

export function PlanConfigurator({ initialPlans, catalog }: { initialPlans: PlanRow[]; catalog: CatalogModule[] }) {
  const router = useRouter();
  const [plans, setPlans] = useState<PlanRow[]>(initialPlans);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [impacts, setImpacts] = useState<Impact[] | null>(null);

  const dirty = useMemo(
    () => plans.length !== initialPlans.length || plans.some((plan, index) => !initialPlans[index] || !sameRow(plan, initialPlans[index])),
    [plans, initialPlans],
  );

  const update = (index: number, patch: Partial<PlanRow>) => setPlans((current) => current.map((plan, i) => (i === index ? { ...plan, ...patch } : plan)));

  function toggleModule(index: number, moduleId: string, on: boolean) {
    const plan = plans[index];
    update(index, { modules: on ? [...plan.modules, moduleId] : plan.modules.filter((m) => m !== moduleId) });
  }

  function toggleFeature(index: number, key: string, on: boolean) {
    const plan = plans[index];
    update(index, { excluded_features: on ? plan.excluded_features.filter((k) => k !== key) : [...plan.excluded_features, key] });
  }

  function addPlan() {
    setPlans((current) => [
      ...current,
      { id: null, name: `New plan ${current.filter((p) => !p.id).length + 1}`, description: "", offer_price: 0, original_price: 0, is_active: false, modules: ["hrms"], excluded_features: [], custom_email_domain: false, activeCompanies: 0 },
    ]);
  }

  async function save(confirm: boolean) {
    setSaving(true);
    setError(null);
    setNotice(null);
    const response = await fetch("/api/superadmin/plans", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ confirm, plans: plans.map(({ activeCompanies: _ignored, ...plan }) => plan) }),
    });
    const result = await response.json().catch(() => ({}));
    setSaving(false);
    if (response.status === 409 && result.needsConfirm) {
      setImpacts(result.impacts);
      return;
    }
    if (!response.ok) {
      setError(result.error ?? "Could not save the plans.");
      return;
    }
    setImpacts(null);
    setNotice(result.saved?.length ? `Saved: ${result.saved.join(", ")}.` : "Nothing to save.");
    router.refresh();
  }

  const number = (value: string) => (value === "" ? 0 : Number(value));

  return (
    <div className="mt-6">
      <div className="overflow-x-auto rounded-xl border border-ink-100 bg-white">
        <table className="w-full min-w-[720px] border-collapse text-sm">
          <thead>
            <tr className="border-b border-ink-100 align-top">
              <th className="sticky left-0 z-10 w-64 bg-white p-3 text-left font-semibold text-ink-700">Plan</th>
              {plans.map((plan, index) => (
                <th key={plan.id ?? `new-${index}`} className="min-w-[200px] border-l border-ink-100 p-3 text-left font-normal">
                  <input className="input font-semibold" aria-label="Plan name" value={plan.name} onChange={(e) => update(index, { name: e.target.value })} />
                  <textarea className="input mt-2 text-xs" rows={3} placeholder="Short description shown on the website" aria-label="Plan description" value={plan.description} onChange={(e) => update(index, { description: e.target.value })} />
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    <label className="text-xs text-ink-500">Offer ₹/yr
                      <input className="input mt-0.5" type="number" min={0} value={plan.offer_price} onChange={(e) => update(index, { offer_price: number(e.target.value) })} />
                    </label>
                    <label className="text-xs text-ink-500">Original ₹
                      <input className="input mt-0.5" type="number" min={0} value={plan.original_price} onChange={(e) => update(index, { original_price: number(e.target.value) })} />
                    </label>
                  </div>
                  <label className="mt-2 flex items-center gap-2 text-xs font-medium text-ink-700">
                    <input type="checkbox" checked={plan.is_active} onChange={(e) => update(index, { is_active: e.target.checked })} />
                    On sale {plan.is_active ? "" : "(shown as Coming Soon)"}
                  </label>
                  <p className="mt-1 text-xs text-ink-400">{plan.id ? `${plan.activeCompanies} active ${plan.activeCompanies === 1 ? "company" : "companies"}` : "Not saved yet"}</p>
                </th>
              ))}
              <th className="w-28 border-l border-ink-100 p-3 align-middle">
                <button type="button" className="btn-secondary inline-flex items-center gap-1 px-3 py-1.5 text-sm" onClick={addPlan}><Plus className="h-4 w-4" /> Add plan</button>
              </th>
            </tr>
          </thead>
          <tbody>
            {catalog.map((module) => (
              <ModuleRows key={module.id} module={module} plans={plans} onModule={toggleModule} onFeature={toggleFeature} />
            ))}
            <tr className="border-t border-ink-100 bg-ink-50/60">
              <td className="sticky left-0 bg-ink-50 p-3 font-semibold text-ink-800">Other</td>
              <td colSpan={plans.length + 1} />
            </tr>
            <tr className="border-t border-ink-100">
              <td className="sticky left-0 bg-white p-3 pl-6 text-ink-700">Custom email domain</td>
              {plans.map((plan, index) => (
                <td key={index} className="border-l border-ink-100 p-3 text-center">
                  <input type="checkbox" aria-label={`Custom email domain in ${plan.name}`} checked={plan.custom_email_domain} onChange={(e) => update(index, { custom_email_domain: e.target.checked })} />
                </td>
              ))}
              <td className="border-l border-ink-100" />
            </tr>
          </tbody>
        </table>
      </div>

      {error && <p className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {notice && <p className="mt-4 rounded-lg bg-green-50 px-3 py-2 text-sm text-green-700">{notice}</p>}

      {impacts && (
        <div className="mt-4 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900" role="alertdialog" aria-label="Confirm plan changes">
          <p className="font-semibold">These changes take access away from companies that are already on these plans.</p>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            {impacts.map((impact) => (
              <li key={impact.planName}>
                <strong>{impact.planName}</strong> ({impact.companies} active {impact.companies === 1 ? "company" : "companies"}):{" "}
                {[
                  impact.deactivated && "taken off sale, so these companies lose access until it is put back on sale",
                  impact.modulesLost.length > 0 && `loses modules ${impact.modulesLost.join(", ")}`,
                  impact.featuresLost.length > 0 && `loses features ${impact.featuresLost.join(", ")}`,
                  impact.emailDomainLost && "loses the custom email domain",
                ].filter(Boolean).join("; ")}
              </li>
            ))}
          </ul>
          <p className="mt-2">Disabled features are switched off in those companies&apos; permission templates and cannot be switched back on until a plan includes them again.</p>
          <div className="mt-3 flex gap-2">
            <button type="button" className="btn-primary" disabled={saving} onClick={() => void save(true)}>{saving ? "Saving…" : "Confirm and save"}</button>
            <button type="button" className="btn-secondary" onClick={() => setImpacts(null)}>Go back</button>
          </div>
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button type="button" className="btn-primary" disabled={!dirty || saving} onClick={() => void save(false)}>{saving && !impacts ? "Saving…" : "Save changes"}</button>
        <button type="button" className="btn-secondary" disabled={!dirty || saving} onClick={() => { setPlans(initialPlans); setImpacts(null); setError(null); }}>Discard changes</button>
        {dirty && <span className="text-xs text-ink-500">You have unsaved changes.</span>}
      </div>
    </div>
  );
}

function ModuleRows({
  module,
  plans,
  onModule,
  onFeature,
}: {
  module: CatalogModule;
  plans: PlanRow[];
  onModule: (index: number, moduleId: string, on: boolean) => void;
  onFeature: (index: number, key: string, on: boolean) => void;
}) {
  const columns = plans.length + 1;
  return (
    <>
      <tr className="border-t border-ink-100 bg-ink-50/60">
        <td className="sticky left-0 bg-ink-50 p-3">
          <div className="flex items-center gap-1.5 font-semibold text-ink-800">
            {module.label}
            {!module.sellable && <span className="badge bg-ink-100 text-ink-500"><Lock className="mr-1 inline h-3 w-3" />Every plan</span>}
          </div>
          <p className="mt-0.5 text-xs font-normal text-ink-500">{module.description}</p>
        </td>
        {plans.map((plan, index) => (
          <td key={index} className="border-l border-ink-100 p-3 text-center">
            {module.sellable ? (
              <input type="checkbox" aria-label={`${module.label} in ${plan.name}`} checked={plan.modules.includes(module.id)} onChange={(e) => onModule(index, module.id, e.target.checked)} />
            ) : (
              <Lock className="mx-auto h-4 w-4 text-ink-300" aria-label="Included in every plan" />
            )}
          </td>
        ))}
        <td className="border-l border-ink-100" />
      </tr>
      {module.sellable && module.features.map((feature) => (
        <tr key={feature.key} className="border-t border-ink-50">
          <td className="sticky left-0 bg-white p-2 pl-8 text-ink-700">{feature.label}</td>
          {plans.map((plan, index) => {
            const moduleOn = plan.modules.includes(module.id);
            const on = moduleOn && !plan.excluded_features.includes(feature.key);
            return (
              <td key={index} className={cn("border-l border-ink-100 p-2 text-center", !moduleOn && "bg-ink-50/40")}>
                <input type="checkbox" disabled={!moduleOn} aria-label={`${feature.label} in ${plan.name}`} checked={on} onChange={(e) => onFeature(index, feature.key, e.target.checked)} />
              </td>
            );
          })}
          <td className="border-l border-ink-100" />
        </tr>
      ))}
      {module.baseline.length > 0 && (
        <tr className="border-t border-ink-50">
          <td colSpan={columns + 0} className="p-2 pl-8 text-xs text-ink-500">
            <span className="font-medium text-ink-600">Always included:</span> {module.baseline.join(" · ")}
          </td>
        </tr>
      )}
    </>
  );
}
