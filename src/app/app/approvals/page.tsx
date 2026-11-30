"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { formatDate, formatINR } from "@/lib/utils";

export default function ApprovalsPage() {
  const supabase = createClient();
  const [steps, setSteps] = useState<any[]>([]);
  const [comments, setComments] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    const { data: auth } = await supabase.auth.getUser();
    const { data: me } = await supabase.from("employees").select("id").eq("user_id", auth.user?.id).single();
    if (!me) return;

    const { data: rows } = await supabase
      .from("approval_steps")
      .select("*")
      .eq("approver_employee_id", me.id)
      .eq("status", "pending")
      .order("created_at");

    // Only approvals the company's plan still covers are shown.
    const allowedResponse = await fetch("/api/app/approvals/allowed", { cache: "no-store" });
    const allowed: string[] = allowedResponse.ok ? (await allowedResponse.json()).allowed ?? [] : [];
    const data = (rows ?? []).filter((step) => allowed.includes(step.entity_type));

    // Hydrate each step with its underlying entity (only leave_request wired for now).
    const hydrated = await Promise.all(
      data.map(async (step) => {
        if (step.entity_type === "leave_request") {
          const { data: lr } = await supabase
            .from("leave_requests")
            .select("*, leave_types(name), employees(name)")
            .eq("id", step.entity_id)
            .single();
          return { ...step, detail: lr };
        }
        if (step.entity_type === "expense_claim") {
          const { data: claim } = await supabase
            .from("expense_claims")
            .select("*, employees(name, email), expense_line_items(*, account_heads(name))")
            .eq("id", step.entity_id)
            .single();
          if (!claim) return { ...step, detail: null };
          const lineItems = await Promise.all((claim.expense_line_items ?? []).map(async (item: any) => ({
            ...item,
            receipt_signed_url: item.receipt_url
              ? (await supabase.storage.from("expense-receipts").createSignedUrl(item.receipt_url, 3600)).data?.signedUrl ?? null
              : null
          })));
          return { ...step, detail: { ...claim, expense_line_items: lineItems } };
        }
        return { ...step, detail: null };
      })
    );
    setSteps(hydrated);
  }

  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function decide(stepId: string, decision: "approved" | "rejected" | "returned") {
    setLoading(stepId);
    setError(null);
    const response = await fetch(`/api/app/approvals/${stepId}/decide`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ decision, comment: comments[stepId] })
    });
    const result = await response.json().catch(() => ({}));
    setLoading(null);
    if (!response.ok) {
      setError(typeof result.error === "string" ? result.error : "Could not update this approval.");
      return;
    }
    load();
  }

  return (
    <div>
      <h1 className="text-2xl font-bold text-ink-900">Pending Approvals</h1>
      <p className="mt-1 text-sm text-ink-500">
        Unified inbox — Leave is fully wired; Timesheet and Expense approvals plug
        into this same table (Database-Schema-v1.md §3).
      </p>

      {error && <p className="mt-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">{error}</p>}

      <div className="mt-6 space-y-4">
        {steps.map((s) => (
          <div key={s.id} className="card">
            {s.entity_type === "leave_request" && s.detail && (
              <>
                <p className="font-semibold text-ink-900">
                  {s.detail.employees?.name} — {s.detail.leave_types?.name}
                </p>
                <p className="text-sm text-ink-500">
                  {formatDate(s.detail.start_date)} to {formatDate(s.detail.end_date)}
                  {s.level === 2 && " · Level 2 approval"}
                </p>
                <p className="mt-1 text-sm text-ink-600">{s.detail.reason}</p>
              </>
            )}
            {s.entity_type === "expense_claim" && s.detail && (
              <>
                <p className="font-semibold text-ink-900">{s.detail.claim_name}</p>
                <p className="text-sm text-ink-500">{s.detail.employees?.name} · {formatDate(s.detail.claim_date)} · Claim total {formatINR(s.detail.total_amount)} · Reimbursement {formatINR(s.detail.reimbursement_amount)}</p>
                {s.detail.claim_notes && <p className="mt-2 text-sm text-ink-600">{s.detail.claim_notes}</p>}
                <div className="mt-3 space-y-2 text-sm">
                  {(s.detail.expense_line_items ?? []).map((item: any) => <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 rounded border border-ink-100 px-3 py-2"><span>{item.account_heads?.name ?? "Expense"} · {formatINR(item.amount)}{item.notes ? ` — ${item.notes}` : ""}</span>{item.receipt_signed_url && <a className="text-brand-600 underline" href={item.receipt_signed_url} target="_blank" rel="noreferrer">View receipt</a>}</div>)}
                </div>
              </>
            )}
            <textarea
              className="input mt-3"
              placeholder="Approval notes or comments (required if rejecting)"
              value={comments[s.id] ?? ""}
              onChange={(e) => setComments((c) => ({ ...c, [s.id]: e.target.value }))}
            />
            <div className="mt-3 flex gap-3">
              <button disabled={loading === s.id} onClick={() => decide(s.id, "approved")} className="btn-primary">Approve</button>
              {s.entity_type === "expense_claim" && <button disabled={loading === s.id} onClick={() => decide(s.id, "returned")} className="btn-secondary">Return to employee</button>}
              <button disabled={loading === s.id} onClick={() => decide(s.id, "rejected")} className="btn-secondary text-red-600">Reject</button>
            </div>
          </div>
        ))}
        {!steps.length && <p className="text-ink-400">No pending approvals.</p>}
      </div>
    </div>
  );
}
