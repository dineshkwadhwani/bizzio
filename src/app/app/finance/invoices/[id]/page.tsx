"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { formatDate } from "@/lib/utils";
import { MailConfigurationStatus } from "@/components/finance/MailConfigurationStatus";

export default function InvoiceDetailPage() {
  const params = useParams();
  const [data, setData] = useState<any>({ invoice: null, lineItems: [] });
  const [receiptData, setReceiptData] = useState<any>(null);
  const [paymentMode, setPaymentMode] = useState("cash");
  const [referenceNumber, setReferenceNumber] = useState("");
  const [paymentComment, setPaymentComment] = useState("");
  const [paymentDate, setPaymentDate] = useState("");
  const [amountReceived, setAmountReceived] = useState("");
  const [tdsAmount, setTdsAmount] = useState("0");
  const [discountAmount, setDiscountAmount] = useState("0");
  const [paymentAttachment, setPaymentAttachment] = useState<{
    path: string;
    name: string;
  } | null>(null);
  const [postToLedger, setPostToLedger] = useState(true);
  const [nonPostingComment, setNonPostingComment] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attachments, setAttachments] = useState<any[]>([]);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [deliveryChallanOpen, setDeliveryChallanOpen] = useState(false);
  const deliveryChallanFrame = useRef<HTMLIFrameElement>(null);
  const [emailSending, setEmailSending] = useState(false);
  const [emailMessage, setEmailMessage] = useState<string | null>(null);
  const [sendCopy, setSendCopy] = useState(false);
  const [invoiceVariant, setInvoiceVariant] = useState<"full" | "adjusted">("full");
  const [advancePaymentMode, setAdvancePaymentMode] = useState("bank_transfer");
  const [advancePaymentAmount, setAdvancePaymentAmount] = useState("");
  const [advancePaymentDate, setAdvancePaymentDate] = useState("");
  const [advanceReference, setAdvanceReference] = useState("");
  const [advanceComment, setAdvanceComment] = useState("");
  const [editingAdvance, setEditingAdvance] = useState(false);
  const [editingAdvanceId, setEditingAdvanceId] = useState("");

  useEffect(() => {
    async function load() {
      const res = await fetch(`/api/app/finance/invoices/${params.id}`);
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "Unable to load invoice.");
        return;
      }
      setData({
        invoice: json.invoice,
        lineItems: json.lineItems || [],
        advanceApplications: json.advanceApplications || [],
        receipts: json.receipts || [],
        canEdit: json.canEdit,
        company: json.company,
      });
      const advanceApplied = (json.advanceApplications || []).reduce(
        (sum: number, application: any) =>
          sum + Number(application.amount || 0),
        0,
      ) + (json.receipts || []).reduce(
        (sum: number, row: any) => sum + Number(row.amount || 0),
        0,
      );
      setAmountReceived(
        String(
          Math.max(
            0,
            Number(json.invoice.total_amount || 0) - advanceApplied,
          ).toFixed(2),
        ),
      );
      setPaymentDate(new Date().toISOString().slice(0, 10));
      setAdvancePaymentDate(new Date().toISOString().slice(0, 10));
      const attachmentResponse = await fetch(
        `/api/app/finance/invoices/${params.id}/attachments`,
      );
      if (attachmentResponse.ok)
        setAttachments((await attachmentResponse.json()).attachments || []);
    }
    if (params.id) load();
  }, [params.id]);

  async function uploadDocument(file: File, kind: "invoice" | "payment") {
    setError(null);
    const supabase = createClient();
    const { data: auth } = await supabase.auth.getUser();
    const { data: userRow } = await supabase
      .from("users")
      .select("company_id")
      .eq("id", auth.user?.id)
      .single();
    if (!userRow?.company_id) {
      setError("Unable to identify the company for this document.");
      return;
    }
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
    const path = `${userRow.company_id}/transactions/${kind}-${params.id}-${Date.now()}-${safeName}`;
    const { data: uploaded, error: uploadError } = await supabase.storage
      .from("transaction-documents")
      .upload(path, file, { upsert: false });
    if (uploadError || !uploaded) {
      setError(uploadError?.message || "Unable to upload the document.");
      return;
    }
    if (kind === "payment") {
      setPaymentAttachment({ path: uploaded.path, name: file.name });
      return;
    }
    const response = await fetch(`/api/app/finance/invoices/${params.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        attachment_path: uploaded.path,
        attachment_name: file.name,
      }),
    });
    const json = await response.json();
    if (!response.ok) {
      setError(
        typeof json.error === "string"
          ? json.error
          : "Document uploaded but could not be linked to the invoice.",
      );
      return;
    }
    setData((current: any) => ({
      ...current,
      invoice: json.invoice || {
        ...current.invoice,
        attachment_path: uploaded.path,
        attachment_name: file.name,
      },
    }));
  }

  async function uploadInvoiceAttachment(file: File) {
    const supabase = createClient();
    const { data: auth } = await supabase.auth.getUser();
    const { data: userRow } = await supabase
      .from("users")
      .select("company_id")
      .eq("id", auth.user?.id)
      .single();
    if (!userRow?.company_id) {
      setError("Unable to identify the company for this document.");
      return;
    }
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
    const path = `${userRow.company_id}/invoices/${params.id}-${Date.now()}-${safeName}`;
    const { data: uploaded, error: uploadError } = await supabase.storage
      .from("transaction-documents")
      .upload(path, file, { upsert: false });
    if (uploadError || !uploaded) {
      setError(uploadError?.message || "Unable to upload the document.");
      return;
    }
    const response = await fetch(
      `/api/app/finance/invoices/${params.id}/attachments`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          storage_path: uploaded.path,
          file_name: file.name,
        }),
      },
    );
    if (!response.ok) {
      setError("Document uploaded but could not be linked to the invoice.");
      return;
    }
    const list = await fetch(
      `/api/app/finance/invoices/${params.id}/attachments`,
    );
    if (list.ok) setAttachments((await list.json()).attachments || []);
  }

  const totals = useMemo(() => {
    return (data.lineItems || []).reduce(
      (acc: any, line: any) => {
        acc.base += Number(line.qty || 0) * Number(line.rate || 0);
        acc.gst +=
          Number(line.cgst_amount || 0) +
          Number(line.sgst_amount || 0) +
          Number(line.igst_amount || 0);
        acc.total += Number(line.line_total || 0);
        return acc;
      },
      { base: 0, gst: 0, total: 0 },
    );
  }, [data.lineItems]);

  const advanceTotal = useMemo(
    () => (data.advanceApplications || []).reduce((sum: number, application: any) => sum + Number(application.amount || 0), 0),
    [data.advanceApplications],
  );

  const receiptTotal = useMemo(
    () => (data.receipts || []).reduce((sum: number, receipt: any) => sum + Number(receipt.amount || 0), 0),
    [data.receipts],
  );

  const adjustedTotal = Math.max(0, totals.total - advanceTotal);

  async function updateStatus(status: "reviewed" | "sent") {
    setError(null);
    setLoading(true);
    const res = await fetch(`/api/app/finance/invoices/${params.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    const json = await res.json();
    setLoading(false);
    if (!res.ok) {
      setError(
        typeof json.error === "string"
          ? json.error
          : "Unable to update invoice.",
      );
      return;
    }
    setData((current: any) => ({
      ...current,
      invoice: json.invoice,
      lineItems: json.lineItems || [],
      advanceApplications:
        json.advanceApplications || current.advanceApplications || [],
    }));
  }

  async function deleteInvoice() {
    if (
      !data.invoice ||
      !window.confirm("Delete this unpaid invoice? This cannot be undone.")
    )
      return;
    setError(null);
    setLoading(true);
    const res = await fetch(`/api/app/finance/invoices/${params.id}`, {
      method: "DELETE",
    });
    const json = await res.json();
    setLoading(false);
    if (!res.ok) {
      setError(
        typeof json.error === "string"
          ? json.error
          : "Unable to delete invoice.",
      );
      return;
    }
    window.location.href = "/app/finance/invoices";
  }

  async function createReceipt() {
    if (!data.invoice) return;
    setError(null);
    setLoading(true);
    const res = await fetch("/api/app/finance/receipts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        invoice_id: data.invoice.id,
        payment_mode: paymentMode,
        reference_number: referenceNumber,
        payment_comment: paymentComment,
        received_at: paymentDate,
        amount_received: Number(amountReceived || data.invoice.total_amount),
        tds_amount: Number(tdsAmount || 0),
        discount_amount: Number(discountAmount || 0),
        attachment_path: paymentAttachment?.path || null,
        attachment_name: paymentAttachment?.name || null,
        post_to_ledger: postToLedger,
        non_posting_comment: nonPostingComment,
      }),
    });
    const json = await res.json();
    setLoading(false);
    if (!res.ok) {
      setError(
        typeof json.error === "string"
          ? json.error
          : "Unable to create receipt.",
      );
      return;
    }
    setReceiptData(json.receipt);
    setData((current: any) => ({
      ...current,
      invoice: { ...current.invoice, status: json.invoice?.status || "paid" },
      lineItems: current.lineItems || [],
      advanceApplications: current.advanceApplications || [],
      receipts: json.receipt ? [...(current.receipts || []), json.receipt] : current.receipts || [],
    }));
    setReferenceNumber("");
    setPaymentComment("");
  }

  async function sendSalesInvoiceEmail() {
    setEmailSending(true);
    setEmailMessage("Sending sales invoice email…");
    try {
      const response = await fetch(
        `/api/app/finance/invoices/${params.id}/send-email`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sendCopy, invoiceVariant }),
        },
      );
      const result = await response.json();
      setEmailMessage(
        response.ok
          ? `Sales invoice email sent successfully to ${result.to}.`
          : (result.error ?? "Could not send sales invoice email."),
      );
    } catch {
      setEmailMessage("Could not reach the email service. Please try again.");
    } finally {
      setEmailSending(false);
    }
  }

  async function recordInvoiceAdvance() {
    if (!data.invoice) return;
    setError(null);
    setLoading(true);
    const response = await fetch(`/api/app/finance/invoices/${params.id}/advance-payment`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        payment_mode: advancePaymentMode,
        amount: Number(advancePaymentAmount),
        received_at: advancePaymentDate,
        reference_number: advanceReference,
        payment_comment: advanceComment,
      }),
    });
    const result = await response.json();
    setLoading(false);
    if (!response.ok) {
      setError(typeof result.error === "string" ? result.error : "Unable to record the invoice advance.");
      return;
    }
    const refreshed = await fetch(`/api/app/finance/invoices/${params.id}`, { cache: "no-store" });
    const json = await refreshed.json();
    if (refreshed.ok) {
      setData((current: any) => ({ ...current, invoice: json.invoice, lineItems: json.lineItems || [], advanceApplications: json.advanceApplications || [], receipt: json.receipt || null, receipts: json.receipts || [], canEdit: json.canEdit, company: json.company }));
    }
    setAdvancePaymentAmount("");
    setAdvanceReference("");
    setAdvanceComment("");
  }

  function startEditingAdvance() {
    const application = data.advanceApplications?.[0];
    const advance = Array.isArray(application?.advance) ? application.advance[0] : application?.advance;
    if (!application || !advance) return;
    setEditingAdvanceId(application.advance_id);
    setAdvancePaymentMode(advance.payment_mode || "bank_transfer");
    setAdvancePaymentAmount(Number(application.amount || 0).toFixed(2));
    setAdvancePaymentDate(String(advance.received_at || "").slice(0, 10));
    setAdvanceReference(advance.reference_number || "");
    setAdvanceComment(advance.payment_comment || "");
    setEditingAdvance(true);
  }

  async function editInvoiceAdvance() {
    if (!data.invoice || !editingAdvanceId) return;
    setError(null);
    setLoading(true);
    const response = await fetch(`/api/app/finance/invoices/${params.id}/advance-payment`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        advance_id: editingAdvanceId,
        payment_mode: advancePaymentMode,
        amount: Number(advancePaymentAmount),
        received_at: advancePaymentDate,
        reference_number: advanceReference,
        payment_comment: advanceComment,
      }),
    });
    const result = await response.json();
    setLoading(false);
    if (!response.ok) {
      setError(typeof result.error === "string" ? result.error : "Unable to edit the invoice advance.");
      return;
    }
    const refreshed = await fetch(`/api/app/finance/invoices/${params.id}`, { cache: "no-store" });
    const json = await refreshed.json();
    if (refreshed.ok) setData((current: any) => ({ ...current, invoice: json.invoice, lineItems: json.lineItems || [], advanceApplications: json.advanceApplications || [], receipt: json.receipt || null, receipts: json.receipts || [], canEdit: json.canEdit, company: json.company }));
    setEditingAdvance(false);
  }

  if (!data.invoice) {
    return (
      <div className="card">
        {error ? (
          <p className="text-red-600">{error}</p>
        ) : (
          <p>Loading invoice…</p>
        )}
      </div>
    );
  }

  const statusLabel =
    data.invoice.status === "paid"
      ? "Paid"
      : data.invoice.status === "sent"
        ? "Sent"
        : data.invoice.status === "reviewed"
          ? "Reviewed"
          : "Draft";

  return (
    <div className="max-w-5xl">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-sm uppercase tracking-wide text-ink-500">
            Sales Invoice
          </p>
          <h1 className="text-2xl font-bold text-ink-900">
            {data.invoice.title}
          </h1>
          <p className="text-sm text-ink-500">{data.invoice.invoice_number}</p>
        </div>
        <span
          className={`badge ${data.invoice.status === "paid" ? "bg-green-50 text-green-700" : data.invoice.status === "sent" ? "bg-blue-50 text-blue-700" : data.invoice.status === "reviewed" ? "bg-amber-50 text-amber-700" : "bg-ink-100 text-ink-500"}`}
        >
          {statusLabel}
        </span>
      </div>

      <div className="card mt-6 space-y-6">
        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <label className="label">Customer</label>
            <p className="text-ink-800">
              {data.invoice.customer?.name || "Unknown customer"}
            </p>
          </div>
          <div>
            <label className="label">Generated from</label>
            <p className="text-ink-800">
              {data.invoice.so_id
                ? data.invoice.sales_order?.so_number || "Sales order"
                : data.invoice.quotation_id
                  ? data.invoice.quotation?.quo_number || "Quotation"
                  : "Standalone invoice"}
            </p>
          </div>
          <div>
            <label className="label">Invoice date</label>
            <p className="text-ink-800">{data.invoice.invoice_date || "—"}</p>
          </div>
        </div>

        <div className="rounded-lg border border-ink-100 bg-ink-50 p-4">
          <label className="label">Invoice documents / PO</label>
          <input
            className="input"
            type="file"
            multiple
            accept="image/*,.pdf,.doc,.docx,.xls,.xlsx"
            onChange={(event) => {
              for (const file of Array.from(event.target.files || []))
                void uploadInvoiceAttachment(file);
            }}
          />
          <div className="mt-2 space-y-1">
            {attachments.map(
              (attachment) =>
                attachment.url && (
                  <a
                    key={attachment.id}
                    className="block text-xs text-brand-600 underline"
                    href={attachment.url}
                    target="_blank"
                    rel="noreferrer"
                  >
                    📎 {attachment.file_name}
                  </a>
                ),
            )}
          </div>
          <p className="mt-2 text-xs text-ink-500">
            You can attach multiple documents.
          </p>
          <label className="label mt-4">Legacy invoice document</label>
          {data.invoice.attachment_name && (
            <p className="mt-2 text-xs text-ink-500">
              Attached: {data.invoice.attachment_name}
            </p>
          )}
        </div>

        <div className="overflow-hidden rounded-lg border border-ink-100">
          <table className="min-w-full text-left text-sm">
            <thead className="bg-ink-50 text-ink-600">
              <tr>
                <th className="px-3 py-2">Description</th>
                <th className="w-16 px-3 py-2 text-center">Qty</th>
                <th className="w-28 px-3 py-2 text-right">Rate</th>
                <th className="w-24 px-3 py-2 text-center">GST</th>
                <th className="w-32 px-3 py-2 text-right">Line Total</th>
              </tr>
            </thead>
            <tbody>
              {(data.lineItems || []).map((line: any) => (
                <tr key={line.id} className="border-t border-ink-100">
                  <td className="px-3 py-2">{line.description}</td>
                  <td className="px-3 py-2 text-center">{line.qty}</td>
                  <td className="px-3 py-2 text-right">
                    ₹{Number(line.rate).toFixed(2)}
                  </td>
                  <td className="px-3 py-2 text-center">{line.gst_percent}%</td>
                  <td className="px-3 py-2 text-right font-medium">
                    ₹{Number(line.line_total).toFixed(2)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="flex justify-end">
          <div className="w-full max-w-sm space-y-2 rounded-lg bg-ink-50 p-4 text-sm text-ink-700">
            <div className="flex justify-between">
              <span>Base</span>
              <span>₹{totals.base.toFixed(2)}</span>
            </div>
            <div className="flex justify-between">
              <span>GST</span>
              <span>₹{totals.gst.toFixed(2)}</span>
            </div>
            <div className="flex justify-between font-semibold text-ink-900">
              <span>Total</span>
              <span>₹{totals.total.toFixed(2)}</span>
            </div>
            {(advanceTotal > 0 || receiptTotal > 0) && (
              <>
                {advanceTotal > 0 && (
                  <div className="flex justify-between border-t border-ink-200 pt-2 text-green-700">
                    <span>Advance applied</span>
                    <span>₹{advanceTotal.toFixed(2)}</span>
                  </div>
                )}
                {receiptTotal > 0 && (
                  <div className={`flex justify-between text-green-700 ${advanceTotal > 0 ? "" : "border-t border-ink-200 pt-2"}`}>
                    <span>Payments received (incl. TDS/discount)</span>
                    <span>₹{receiptTotal.toFixed(2)}</span>
                  </div>
                )}
                <div className="flex justify-between font-semibold text-ink-900">
                  <span>Balance due</span>
                  <span>₹{Math.max(0, totals.total - advanceTotal - receiptTotal).toFixed(2)}</span>
                </div>
              </>
            )}
          </div>
        </div>

        {error && <p className="text-sm text-red-600">{error}</p>}

        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            className="btn-secondary flex-1"
            onClick={() => setDeliveryChallanOpen(true)}
          >
            Print Delivery Challan
          </button>
          <button
            type="button"
            className="btn-secondary flex-1"
            onClick={() => {
              setEmailMessage(null);
              setReviewOpen(true);
            }}
          >
            Review Sales Invoice Mail
          </button>
          {data.canEdit && data.invoice.status === "draft" && (
            <>
              <Link
                href={`/app/finance/invoices/${data.invoice.id}/edit`}
                className="btn-secondary flex-1 text-center"
              >
                Edit Draft
              </Link>
              <button
                type="button"
                className="btn-secondary flex-1"
                disabled={loading}
                onClick={() => updateStatus("reviewed")}
              >
                {loading ? "Updating…" : "Mark Reviewed"}
              </button>
            </>
          )}
          {data.canEdit && (data.invoice.status === "reviewed" || (["sent", "paid"].includes(data.invoice.status) && data.advanceApplications?.length > 0 && !data.receipts?.length)) && (
            <>
              <Link
                href={`/app/finance/invoices/${data.invoice.id}/edit`}
                className="btn-secondary flex-1 text-center"
              >
                Edit Invoice
              </Link>
            </>
          )}
          {data.invoice.status !== "paid" && (
            <button
              type="button"
              className="btn-secondary flex-1 text-red-600"
              disabled={loading}
              onClick={() => void deleteInvoice()}
            >
              Delete Invoice
            </button>
          )}
        </div>

        {data.invoice.status === "draft" && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-4">
            <div className="flex items-center justify-between gap-3"><h2 className="text-lg font-semibold text-ink-800">{editingAdvance ? "Edit advance payment" : "Record advance payment against this invoice"}</h2>{editingAdvance && <button type="button" className="text-sm text-ink-500 underline" onClick={() => setEditingAdvance(false)}>Cancel</button>}</div>
            <p className="mt-1 text-xs text-ink-600">The payment will be posted to Bank/Cash and Customer Advances now. It will be applied to this invoice when the draft is marked reviewed.</p>
            {!editingAdvance && advanceTotal > 0 && <div className="mt-4 rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-800"><p><strong>Advance recorded:</strong> ₹{advanceTotal.toFixed(2)}</p><p className="mt-1 text-xs">{(() => { const application = data.advanceApplications?.[0]; const advance = Array.isArray(application?.advance) ? application.advance[0] : application?.advance; return `${advance?.payment_mode === "bank_transfer" ? "Bank Transfer" : advance?.payment_mode || "Payment"} on ${advance?.received_at ? formatDate(advance.received_at) : "date unavailable"}${advance?.reference_number ? ` · ${advance.reference_number}` : ""}`; })()}</p><button type="button" className="btn-secondary mt-3" onClick={startEditingAdvance}>Edit Advance Payment</button></div>}
            {(editingAdvance || advanceTotal === 0) && <>
            <div className="mt-4 grid gap-4 md:grid-cols-4">
              <label><span className="label">Amount received</span><input className="input" type="number" min="0.01" max={Math.max(0, totals.total - advanceTotal)} step="0.01" value={advancePaymentAmount} onChange={(e) => setAdvancePaymentAmount(e.target.value)} /></label>
              <label><span className="label">Payment mode</span><select className="input" value={advancePaymentMode} onChange={(e) => setAdvancePaymentMode(e.target.value)}><option value="bank_transfer">Bank Transfer</option><option value="cash">Cash</option><option value="cheque">Cheque</option></select></label>
              <label><span className="label">Advance date</span><input className="input" type="date" value={advancePaymentDate} onChange={(e) => setAdvancePaymentDate(e.target.value)} /></label>
              <label><span className="label">Reference</span><input className="input" value={advanceReference} onChange={(e) => setAdvanceReference(e.target.value)} placeholder="UTR / cheque number" /></label>
              <label className="md:col-span-4"><span className="label">Payment comments (optional)</span><textarea className="input" rows={2} value={advanceComment} onChange={(e) => setAdvanceComment(e.target.value)} placeholder="Add a note about this advance payment" /></label>
            </div>
            <button type="button" className="btn-primary mt-4" disabled={loading || !advancePaymentAmount || Number(advancePaymentAmount) <= 0} onClick={() => void (editingAdvance ? editInvoiceAdvance() : recordInvoiceAdvance())}>{loading ? (editingAdvance ? "Saving…" : "Recording…") : (editingAdvance ? "Save Advance Changes" : "Record Advance Payment")}</button>
            </>}
          </div>
        )}

        {data.invoice.status !== "paid" && (
          <div className="rounded-lg border border-ink-100 bg-ink-50 p-4">
            <h2 className="text-lg font-semibold text-ink-800">
              Create Receipt
            </h2>
            <div className="mt-4 grid gap-4 md:grid-cols-2">
              <div>
                <label className="label">Payment Mode</label>
                <select
                  className="input"
                  value={paymentMode}
                  onChange={(e) => setPaymentMode(e.target.value)}
                >
                  <option value="cash">Cash</option>
                  <option value="cheque">Cheque</option>
                  <option value="bank_transfer">Bank Transfer</option>
                </select>
              </div>
              <div>
                <label className="label">Reference</label>
                <input
                  className="input"
                  value={referenceNumber}
                  onChange={(e) => setReferenceNumber(e.target.value)}
                  placeholder="Cheque number / UTR / notes"
                />
              </div>
              <div className="md:col-span-2">
                <label className="label">Payment comments (optional)</label>
                <textarea
                  className="input"
                  rows={2}
                  value={paymentComment}
                  onChange={(e) => setPaymentComment(e.target.value)}
                  placeholder="Add a note about this payment"
                />
              </div>
              <div>
                <label className="label">Balance due after advance (₹)</label>
                <input
                  className="input"
                  value={Math.max(
                    0,
                    Number(data.invoice.total_amount) -
                      Number(
                        data.advanceApplications?.reduce(
                          (sum: number, application: any) =>
                            sum + Number(application.amount || 0),
                          0,
                        ) || 0,
                      ),
                  ).toFixed(2)}
                  readOnly
                />
              </div>
              <div>
                <label className="label">GST amount (₹)</label>
                <input
                  className="input"
                  value={Number(data.invoice.gst_amount || 0).toFixed(2)}
                  readOnly
                />
              </div>
              <div>
                <label className="label">TDS deducted (₹)</label>
                <input
                  className="input"
                  type="number"
                  min="0"
                  max={Math.max(
                    0,
                    Number(data.invoice.total_amount) -
                      Number(
                        data.advanceApplications?.reduce(
                          (sum: number, application: any) =>
                            sum + Number(application.amount || 0),
                          0,
                        ) || 0,
                      ),
                  )}
                  step="0.01"
                  value={tdsAmount}
                  onChange={(e) => {
                    setTdsAmount(e.target.value);
                    setDiscountAmount("0");
                    setAmountReceived(
                      Math.max(
                        0,
                        Number(data.invoice.total_amount) -
                          Number(
                            data.advanceApplications?.reduce(
                              (sum: number, application: any) =>
                                sum + Number(application.amount || 0),
                              0,
                            ) || 0,
                          ) -
                          Number(e.target.value || 0),
                      ).toFixed(2),
                    );
                  }}
                />
              </div>
              <div>
                <label className="label">Discount (₹)</label>
                <input
                  className="input"
                  type="number"
                  min="0"
                  max={Math.max(
                    0,
                    Number(data.invoice.total_amount) -
                      Number(
                        data.advanceApplications?.reduce(
                          (sum: number, application: any) =>
                            sum + Number(application.amount || 0),
                          0,
                        ) || 0,
                      ),
                  )}
                  step="0.01"
                  value={discountAmount}
                  onChange={(e) => {
                    setDiscountAmount(e.target.value);
                    setTdsAmount("0");
                    setAmountReceived(
                      Math.max(
                        0,
                        Number(data.invoice.total_amount) -
                          Number(
                            data.advanceApplications?.reduce(
                              (sum: number, application: any) =>
                                sum + Number(application.amount || 0),
                              0,
                            ) || 0,
                          ) -
                          Number(e.target.value || 0),
                      ).toFixed(2),
                    );
                  }}
                />
              </div>
              <div>
                <label className="label">Amount actually received (₹)</label>
                <input
                  className="input"
                  type="number"
                  min="0.01"
                  max={Math.max(
                    0,
                    Number(data.invoice.total_amount) -
                      Number(
                        data.advanceApplications?.reduce(
                          (sum: number, application: any) =>
                            sum + Number(application.amount || 0),
                          0,
                        ) || 0,
                      ),
                  )}
                  step="0.01"
                  value={amountReceived}
                  readOnly
                />
              </div>
              <div>
                <label className="label">Payment recorded date</label>
                <input
                  className="input"
                  type="date"
                  value={paymentDate}
                  onChange={(event) => setPaymentDate(event.target.value)}
                  required
                />
                <p className="mt-1 text-xs text-ink-500">
                  The sales invoice uses its invoice date; the bank receipt uses
                  this date.
                </p>
              </div>
              <div>
                <label className="label">Payment document (optional)</label>
                <input
                  className="input"
                  type="file"
                  accept="image/*,.pdf,.doc,.docx,.xls,.xlsx"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) void uploadDocument(file, "payment");
                  }}
                />
                {paymentAttachment && (
                  <p className="mt-2 text-xs text-ink-500">
                    Attached: {paymentAttachment.name}
                  </p>
                )}
              </div>
              <label className="flex items-center gap-2 md:col-span-2">
                <input
                  type="checkbox"
                  checked={postToLedger}
                  onChange={(e) => setPostToLedger(e.target.checked)}
                />{" "}
                <span className="text-sm text-ink-700">Post to ledger</span>
              </label>
              {!postToLedger && (
                <div className="md:col-span-2">
                  <label className="label">
                    Why was this payment not posted to the ledger? (required)
                  </label>
                  <textarea
                    className="input mt-1 w-full"
                    value={nonPostingComment}
                    onChange={(e) => setNonPostingComment(e.target.value)}
                    required
                  />
                </div>
              )}
            </div>
            <p className="mt-3 text-xs text-ink-500">
              GST is credited to GST Payable. The remaining invoice amount is
              credited to Sales. A short receipt is posted to TDS Receivable or
              Sales Discounts as selected.
            </p>
            <button
              type="button"
              className="btn-primary mt-4"
              disabled={loading}
              onClick={createReceipt}
            >
              {loading ? "Posting…" : "Create Receipt"}
            </button>
          </div>
        )}

        {receiptData && (
          <div className="rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-700">
            Receipt created successfully: {receiptData.receipt_number}
          </div>
        )}
      </div>
      {reviewOpen && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-ink-900/50 p-4 md:p-10"
          role="dialog"
          aria-modal="true"
          aria-label="Sales invoice email preview"
        >
          <div className="w-full max-w-3xl overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-ink-100 px-6 py-4">
              <div>
                <h2 className="text-lg font-semibold text-ink-900">
                  Review Sales Invoice Mail
                </h2>
                <p className="text-sm text-ink-500">
                  This is how the sales invoice will appear to the customer.
                </p>
              </div>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setReviewOpen(false)}
              >
                Close
              </button>
            </div>
            <div className="max-h-[70vh] overflow-y-auto bg-ink-50 p-4 md:p-8">
              <MailConfigurationStatus />
              {advanceTotal > 0 && <div className="mx-auto mb-4 flex max-w-2xl items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-ink-700"><span>Choose the invoice version to preview and send.</span><select className="input max-w-xs" value={invoiceVariant} onChange={(e) => setInvoiceVariant(e.target.value as "full" | "adjusted")}><option value="full">Full invoice</option><option value="adjusted">Adjusted invoice</option></select></div>}
              <div className="mx-auto max-w-2xl rounded-xl border border-ink-100 bg-white p-6 shadow-sm md:p-8">
                {data.company?.logo_url ? (
                  <img
                    src={data.company.logo_url}
                    alt={`${data.company.name} logo`}
                    className="mb-6 max-h-16 max-w-[220px]"
                  />
                ) : (
                  <p className="mb-6 text-2xl font-bold text-ink-900">
                    {data.company?.name || "Bizzio Online"}
                  </p>
                )}
                <p className="text-base">
                  Dear{" "}
                  {data.invoice.customer?.contact_person ||
                    data.invoice.customer?.name ||
                    "Customer"}
                  ,
                </p>
                <p className="mt-4 text-sm leading-6 text-ink-600">
                  Please find below the sales invoice issued by{" "}
                  <strong>{data.company?.name || "your company"}</strong>.
                </p>
                <div className="mt-5 grid gap-3 rounded-lg bg-ink-50 p-4 text-sm md:grid-cols-3">
                  <div>
                    <span className="block text-xs text-ink-400">
                      Invoice number
                    </span>
                    <strong>{data.invoice.invoice_number}</strong>
                  </div>
                  <div>
                    <span className="block text-xs text-ink-400">Title</span>
                    <strong>{data.invoice.title}</strong>
                  </div>
                  <div>
                    <span className="block text-xs text-ink-400">Date</span>
                    <strong>{formatDate(data.invoice.invoice_date)}</strong>
                  </div>
                </div>
                <div className="mt-6 overflow-hidden rounded-lg border border-ink-100">
                  <table className="min-w-full text-left text-xs">
                    <thead className="bg-ink-900 text-white">
                      <tr>
                        <th className="px-3 py-2">Description</th>
                        <th className="px-3 py-2 text-right">Qty</th>
                        <th className="px-3 py-2 text-right">Rate</th>
                        <th className="px-3 py-2 text-right">Tax</th>
                        <th className="px-3 py-2 text-right">Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.lineItems.map((line: any) => (
                        <tr key={line.id} className="border-t border-ink-100">
                          <td className="px-3 py-2">{line.description}</td>
                          <td className="px-3 py-2 text-right">{line.qty}</td>
                          <td className="px-3 py-2 text-right">
                            ₹{Number(line.rate || 0).toFixed(2)}
                          </td>
                          <td className="px-3 py-2 text-right">
                            {Number(line.gst_percent || 0).toFixed(2)}%
                          </td>
                          <td className="px-3 py-2 text-right font-semibold">
                            ₹{Number(line.line_total || 0).toFixed(2)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="ml-auto mt-5 max-w-xs space-y-2 text-sm">
                  <div className="flex justify-between">
                    <span>Subtotal</span>
                    <span>₹{totals.base.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Taxes</span>
                    <span>₹{totals.gst.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between border-t-2 border-ink-900 pt-2 font-bold">
                    <span>Grand total</span>
                    <span>₹{(invoiceVariant === "adjusted" ? adjustedTotal : totals.total).toFixed(2)}</span>
                  </div>
                  {invoiceVariant === "adjusted" && advanceTotal > 0 && <><div className="flex justify-between text-green-700"><span>Advance applied</span><span>₹{advanceTotal.toFixed(2)}</span></div><div className="flex justify-between font-bold"><span>Balance due</span><span>₹{adjustedTotal.toFixed(2)}</span></div></>}
                </div>
                <p className="mt-7 text-sm leading-6 text-ink-600">
                  Please let us know if you have any questions regarding this
                  sales invoice.
                </p>
                <p className="mt-5 text-sm leading-6">
                  Warm regards,
                  <br />
                  <strong>Operations</strong>
                  <br />
                  {data.company?.name}
                </p>
              </div>
            </div>
            <div className="border-t border-ink-100 bg-white px-6 py-4">
              <p className="text-sm text-ink-700">
                This sales invoice will be sent to{" "}
                <strong>
                  {data.invoice.customer?.contact_email ||
                    "the customer email address"}
                </strong>
                .
              </p>
              {emailMessage && (
                <p
                  role="status"
                  aria-live="polite"
                  className={`mt-3 rounded-lg px-3 py-2 text-sm ${emailMessage.startsWith("Sales invoice email sent") ? "bg-green-50 text-green-700" : "bg-amber-50 text-amber-700"}`}
                >
                  {emailMessage}
                </p>
              )}
              <label className="mt-3 flex items-start gap-2 text-sm text-ink-700">
                <input
                  type="checkbox"
                  checked={sendCopy}
                  onChange={(event) => setSendCopy(event.target.checked)}
                  className="mt-0.5"
                />
                <span>
                  Send a copy to me
                  <span className="block text-xs text-ink-500">
                    The copy will be sent by BCC to your signed-in email
                    address.
                  </span>
                </span>
              </label>
              <div className="mt-4 flex justify-end">
                <button
                  type="button"
                  className="btn-primary"
                  disabled={emailSending}
                  onClick={() => void sendSalesInvoiceEmail()}
                >
                  {emailSending ? "Sending…" : "Send Sales Invoice Mail"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {deliveryChallanOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink-900/50 p-4 md:p-8"
          role="dialog"
          aria-modal="true"
          aria-label="Delivery Challan preview"
        >
          <div className="flex h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-ink-100 px-6 py-4">
              <div>
                <h2 className="text-lg font-semibold text-ink-900">
                  Print Delivery Challan
                </h2>
                <p className="text-sm text-ink-500">
                  Review the challan before printing.
                </p>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  className="btn-primary"
                  onClick={() =>
                    deliveryChallanFrame.current?.contentWindow?.print()
                  }
                >
                  Print / Save as PDF
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setDeliveryChallanOpen(false)}
                >
                  Close
                </button>
              </div>
            </div>
            <iframe
              ref={deliveryChallanFrame}
              title="Delivery Challan preview"
              src={`/print/delivery-challan/${data.invoice.id}?embedded=1`}
              className="min-h-0 flex-1 border-0"
            />
          </div>
        </div>
      )}
    </div>
  );
}
