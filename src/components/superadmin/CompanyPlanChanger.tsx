"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

type PlanOption = { id: string; name: string; is_active: boolean; offer_price: number };
type Review = { from: string; to: string; gains: string[]; losses: string[] };

/** Moves a company to another plan after showing what it gains and loses. */
export function CompanyPlanChanger({ companyId, currentPlanId, plans }: { companyId: string; currentPlanId: string | null; plans: PlanOption[] }) {
  const router = useRouter();
  const [planId, setPlanId] = useState("");
  const [review, setReview] = useState<Review | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  async function send(confirm: boolean) {
    setSaving(true);
    setError(null);
    setDone(null);
    const response = await fetch(`/api/superadmin/companies/${companyId}/plan`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ plan_id: planId, confirm }),
    });
    const result = await response.json().catch(() => ({}));
    setSaving(false);
    if (response.status === 409 && result.needsConfirm) {
      setReview(result);
      return;
    }
    if (!response.ok) {
      setError(result.error ?? "Could not change the plan.");
      return;
    }
    setReview(null);
    setPlanId("");
    setDone(`The company is now on ${result.plan}.`);
    router.refresh();
  }

  return (
    <div className="mt-4 border-t border-ink-100 pt-4">
      <h3 className="text-sm font-semibold text-ink-900">Change plan</h3>
      <div className="mt-2 flex flex-wrap items-end gap-2">
        <label className="text-xs text-ink-500">
          Move to
          <select className="input mt-1 min-w-[200px]" value={planId} onChange={(event) => { setPlanId(event.target.value); setReview(null); setError(null); setDone(null); }}>
            <option value="">Choose a plan…</option>
            {plans.filter((plan) => plan.id !== currentPlanId).map((plan) => (
              <option key={plan.id} value={plan.id} disabled={!plan.is_active}>{plan.name}{plan.is_active ? "" : " (not on sale)"}</option>
            ))}
          </select>
        </label>
        <button type="button" className="btn-secondary" disabled={!planId || saving} onClick={() => void send(false)}>Review change</button>
      </div>

      {review && (
        <div className="mt-3 rounded-xl border border-ink-200 bg-ink-50 p-4 text-sm" role="alertdialog" aria-label="Confirm plan change">
          <p className="font-semibold text-ink-900">{review.from} → {review.to}</p>
          {review.gains.length > 0 && <p className="mt-2 text-green-700"><strong>Gains:</strong> {review.gains.join(", ")}</p>}
          {review.losses.length > 0 && <p className="mt-2 text-amber-800"><strong>Loses:</strong> {review.losses.join(", ")}. Permission settings for lost modules are kept and work again if the company moves back; features the new plan excludes are switched off in its templates.</p>}
          {review.gains.length === 0 && review.losses.length === 0 && <p className="mt-2 text-ink-600">The two plans include the same modules and features.</p>}
          <p className="mt-2 text-ink-500">Gained modules are available immediately, but only people whose permission template turns them on will see them. The company admin can adjust templates.</p>
          <div className="mt-3 flex gap-2">
            <button type="button" className="btn-primary" disabled={saving} onClick={() => void send(true)}>{saving ? "Changing…" : "Confirm change"}</button>
            <button type="button" className="btn-secondary" onClick={() => setReview(null)}>Cancel</button>
          </div>
        </div>
      )}
      {error && <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {done && <p className="mt-3 rounded-lg bg-green-50 px-3 py-2 text-sm text-green-700">{done}</p>}
    </div>
  );
}
