import { NextResponse } from "next/server";
import { z } from "zod";
import { requireOperations } from "@/lib/auth-guard";
import { createClient } from "@/lib/supabase/server";
import { ensureInvoiceIssuedJournal, findPaymentAccount, postPendingAdvanceApplications, updateAdvanceApplication } from "@/lib/finance-ledger";
import { collectTransactionAttachmentRefs, removeUnreferencedAttachments } from "@/lib/attachment-cleanup";
import { canEditInvoices, isFinanceManager } from "@/lib/transaction-access";

const LineItemSchema = z.object({
  description: z.string().min(1),
  qty: z.coerce.number().positive(),
  rate: z.coerce.number().min(0),
  gst_percent: z.coerce.number().min(0).max(100).default(18),
  gst_type: z.enum(["cgst_sgst", "igst"]).default("cgst_sgst")
});

const UpdateSchema = z.object({
  title: z.string().trim().min(1).optional(),
  invoice_number: z.string().trim().min(1).optional(),
  customer_id: z.string().uuid().optional(),
  invoice_date: z.string().date().optional(),
  status: z.enum(["draft", "reviewed", "sent", "paid"]).optional(),
  lines: z.array(LineItemSchema).optional(),
  advance_application: z.object({ advance_id: z.string().uuid(), amount: z.coerce.number().nonnegative() }).optional().nullable(),
  attachment_path: z.string().optional().nullable(),
  attachment_name: z.string().optional().nullable(),
  receipt: z.object({
    payment_mode: z.enum(["cash", "cheque", "bank_transfer"]),
    reference_number: z.string().optional().or(z.literal("")),
    amount_received: z.coerce.number().positive(),
    tds_amount: z.coerce.number().nonnegative().default(0),
    discount_amount: z.coerce.number().nonnegative().default(0),
    received_at: z.string().date()
  }).optional()
});

function calculateLineAmounts(line: { qty: number; rate: number; gst_percent: number; gst_type: "cgst_sgst" | "igst" }) {
  const baseAmount = Number((line.qty * line.rate).toFixed(2));
  const gstAmount = Number(((baseAmount * line.gst_percent) / 100).toFixed(2));
  const cgstAmount = line.gst_type === "cgst_sgst" ? Number((gstAmount / 2).toFixed(2)) : 0;
  const sgstAmount = line.gst_type === "cgst_sgst" ? Number((gstAmount / 2).toFixed(2)) : 0;
  const igstAmount = line.gst_type === "igst" ? gstAmount : 0;
  const lineTotal = Number((baseAmount + gstAmount).toFixed(2));

  return {
    qty: line.qty,
    rate: line.rate,
    gst_percent: line.gst_percent,
    gst_type: line.gst_type,
    cgst_amount: cgstAmount,
    sgst_amount: sgstAmount,
    igst_amount: igstAmount,
    line_total: lineTotal
  };
}

export async function GET(_request: Request, { params }: { params: { id: string } }) {
  try {
    const guard = await requireOperations("operations_sales_invoices");
    const supabase = createClient();
    const { data: invoice, error: invoiceError } = await supabase
      .from("invoices")
      .select("*, customer:customers(*), sales_order:sales_orders(id, so_number, status), quotation:quotations(id, quo_number)")
      .eq("id", params.id)
      .eq("company_id", guard.employee.company_id)
      .single();

    if (invoiceError) {
      if (invoiceError.code === "PGRST116") return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
      return NextResponse.json({ error: invoiceError.message }, { status: 500 });
    }

    const { data: lineItems, error: lineError } = await supabase
      .from("invoice_line_items")
      .select("*")
      .eq("invoice_id", params.id)
      .eq("company_id", guard.employee.company_id)
      .order("id", { ascending: true });

    if (lineError) return NextResponse.json({ error: lineError.message }, { status: 500 });
    const { data: company } = await supabase.from("companies").select("name, logo_url").eq("id", guard.employee.company_id).single();
    const [{ data: advanceApplications, error: advanceApplicationError }, { data: receipts }] = await Promise.all([
      supabase
      .from("customer_advance_applications")
      .select("id, advance_id, amount, journal_id, created_at, advance:customer_advances(id, amount, applied_amount, reference_number, received_at, payment_mode, payment_comment)")
      .eq("company_id", guard.employee.company_id)
      .eq("invoice_id", params.id)
      .order("created_at", { ascending: true }),
      supabase.from("receipts").select("*").eq("company_id", guard.employee.company_id).eq("invoice_id", params.id).order("received_at", { ascending: true })
    ]);
    if (advanceApplicationError) return NextResponse.json({ error: advanceApplicationError.message }, { status: 500 });
    const canEdit = canEditInvoices(guard.employee as any) && (invoice.status === "paid" ? isFinanceManager(guard.employee as any) : invoice.created_by === guard.employee.id);
    return NextResponse.json({ invoice, lineItems: lineItems ?? [], advanceApplications: advanceApplications ?? [], receipt: receipts?.[0] ?? null, receipts: receipts ?? [], canEdit, company });
  } catch (error) {
    return error as Response;
  }
}

export async function PATCH(request: Request, { params }: { params: { id: string } }) {
  try {
    const guard = await requireOperations("operations_sales_invoices");
    const parsed = UpdateSchema.safeParse(await request.json());

    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
    }

    const supabase = createClient();
    const { data: existing, error: existingError } = await supabase
      .from("invoices")
      .select("*")
      .eq("id", params.id)
      .eq("company_id", guard.employee.company_id)
      .single();

    if (existingError || !existing) {
      return NextResponse.json({ error: existingError?.code === "PGRST116" ? "Invoice not found" : existingError?.message || "Invoice not found" }, { status: existingError?.code === "PGRST116" ? 404 : 500 });
    }

    if (parsed.data.invoice_number !== undefined && existing.status !== "draft" && parsed.data.invoice_number.trim() !== existing.invoice_number) {
      return NextResponse.json({ error: "The sales invoice number can only be changed while the invoice is a draft." }, { status: 400 });
    }

    const [{ data: receipts, error: receiptsError }, { data: advanceApplications, error: applicationsError }] = await Promise.all([
      supabase.from("receipts").select("id").eq("company_id", guard.employee.company_id).eq("invoice_id", params.id).limit(1),
      supabase.from("customer_advance_applications").select("id, advance_id, amount, journal_id").eq("company_id", guard.employee.company_id).eq("invoice_id", params.id)
    ]);
    if (receiptsError || applicationsError) return NextResponse.json({ error: receiptsError?.message || applicationsError?.message }, { status: 500 });
    if (!canEditInvoices(guard.employee as any)) return NextResponse.json({ error: "The Edit invoices permission is required." }, { status: 403 });
    const financeManager = isFinanceManager(guard.employee as any);
    if (existing.status === "paid" && !financeManager) return NextResponse.json({ error: "Paid invoices can only be edited by a finance manager." }, { status: 403 });
    if (existing.status !== "paid" && existing.created_by !== guard.employee.id) return NextResponse.json({ error: "Only the invoice creator can edit an unpaid invoice." }, { status: 403 });

    const customerChanged = parsed.data.customer_id !== undefined && parsed.data.customer_id !== existing.customer_id;
    if (parsed.data.lines && advanceApplications?.length && !receipts?.length) {
      if (customerChanged) return NextResponse.json({ error: "The customer cannot be changed while an advance is applied." }, { status: 400 });
      const requestedAdvance = parsed.data.advance_application;
      if (requestedAdvance && !advanceApplications?.some((application) => requestedAdvance.advance_id === application.advance_id && Math.abs(requestedAdvance.amount - Number(application.amount)) <= 0.005)) {
        return NextResponse.json({ error: "Change the advance application separately from the invoice line items." }, { status: 400 });
      }

      const calculated = parsed.data.lines.map((line) => ({ description: line.description.trim(), ...calculateLineAmounts(line) }));
      const totals = calculated.reduce((sum, line) => ({
        base: sum.base + Number(line.qty) * Number(line.rate),
        gst: sum.gst + line.cgst_amount + line.sgst_amount + line.igst_amount,
        total: sum.total + line.line_total
      }), { base: 0, gst: 0, total: 0 });
      if (parsed.data.status && parsed.data.status !== existing.status) return NextResponse.json({ error: "Change the invoice status separately from its line items." }, { status: 400 });
      const { error: editError } = await supabase.rpc("edit_invoice_with_advances_atomic", {
        p_company_id: guard.employee.company_id, p_actor_employee_id: guard.employee.id, p_invoice_id: params.id,
        p_expected_status: existing.status,
        p_payload: { title: parsed.data.title, invoice_number: parsed.data.invoice_number, invoice_date: parsed.data.invoice_date, base_amount: Number(totals.base.toFixed(2)), gst_amount: Number(totals.gst.toFixed(2)), total_amount: Number(totals.total.toFixed(2)), attachment_path: parsed.data.attachment_path, attachment_name: parsed.data.attachment_name },
        p_lines: calculated
      });
      if (editError) return NextResponse.json({ error: editError.message }, { status: 400 });
      const [{ data: invoice, error: invoiceError }, { data: lineItems, error: lineError }] = await Promise.all([
        supabase.from("invoices").select("*").eq("id", params.id).eq("company_id", guard.employee.company_id).single(),
        supabase.from("invoice_line_items").select("*").eq("invoice_id", params.id).eq("company_id", guard.employee.company_id).order("id")
      ]);
      if (invoiceError || lineError) return NextResponse.json({ error: invoiceError?.message || lineError?.message }, { status: 500 });
      return NextResponse.json({ invoice, lineItems: lineItems ?? [] });
    }

    const { data: existingReceipt } = await supabase.from("receipts").select("*").eq("company_id", guard.employee.company_id).eq("invoice_id", params.id).maybeSingle();
    let receiptStatusOverride: "sent" | "paid" | null = null;
    if (parsed.data.receipt) {
      if (!existingReceipt) return NextResponse.json({ error: "No receipt is recorded against this invoice." }, { status: 400 });
      if (!isFinanceManager(guard.employee as any)) return NextResponse.json({ error: "Only an authorized finance manager can edit a recorded receipt." }, { status: 403 });
      if (parsed.data.receipt.tds_amount > 0 && parsed.data.receipt.discount_amount > 0) return NextResponse.json({ error: "Use either TDS or discount, not both." }, { status: 400 });
      const grossAmount = Number((parsed.data.receipt.amount_received + parsed.data.receipt.tds_amount + parsed.data.receipt.discount_amount).toFixed(2));
      if (grossAmount <= 0 || grossAmount > Number(existing.total_amount) + 0.005) return NextResponse.json({ error: "The received amount cannot exceed the invoice total." }, { status: 400 });
      const receiptChanged = Number(existingReceipt.amount_received || existingReceipt.amount) !== parsed.data.receipt.amount_received
        || existingReceipt.payment_mode !== parsed.data.receipt.payment_mode
        || (existingReceipt.reference_number || "") !== (parsed.data.receipt.reference_number?.trim() || "")
        || Number(existingReceipt.tds_amount || 0) !== parsed.data.receipt.tds_amount
        || Number(existingReceipt.discount_amount || 0) !== parsed.data.receipt.discount_amount
        || String(existingReceipt.received_at || "").slice(0, 10) !== parsed.data.receipt.received_at;
      if (receiptChanged) {
        const customer = await supabase.from("customers").select("party_account_head_id").eq("id", existing.customer_id).eq("company_id", guard.employee.company_id).single();
        if (!customer.data?.party_account_head_id) return NextResponse.json({ error: "Customer receivable account is missing." }, { status: 400 });
        const paymentAccount = await findPaymentAccount(supabase, guard.employee.company_id, parsed.data.receipt.payment_mode);
        if (paymentAccount.error || !paymentAccount.data) return NextResponse.json({ error: "The payment account is missing or inactive." }, { status: 400 });
        const deltaTreatment = parsed.data.receipt.tds_amount > 0 ? "tds" : parsed.data.receipt.discount_amount > 0 ? "discount" : null;
        const accountNames = deltaTreatment === "tds" ? ["TDS Receivable"] : deltaTreatment === "discount" ? ["Sales Discounts"] : [];
        const { data: deltaAccount } = accountNames.length ? await supabase.from("account_heads").select("id").eq("company_id", guard.employee.company_id).eq("name", accountNames[0]).eq("is_active", true).maybeSingle() : { data: null };
        if (deltaTreatment && !deltaAccount) return NextResponse.json({ error: `${deltaTreatment === "tds" ? "TDS Receivable" : "Sales Discounts"} account is missing.` }, { status: 400 });
        const journalId = existingReceipt.journal_id;
        if (journalId && existingReceipt.post_to_ledger !== false) {
          const { data: oldEntries } = await supabase.from("ledger_entries").select("transaction_event_id").eq("company_id", guard.employee.company_id).eq("journal_id", journalId).limit(1);
          const eventId = oldEntries?.[0]?.transaction_event_id;
          await supabase.from("ledger_entries").delete().eq("company_id", guard.employee.company_id).eq("journal_id", journalId);
          const description = `Payment for invoice ${existing.invoice_number}`;
          const lines = [
            { account_head_id: paymentAccount.data.id, amount: parsed.data.receipt.amount_received, entry_type: "debit", label: parsed.data.receipt.payment_mode === "cash" ? "Cash" : "Bank" },
            { account_head_id: customer.data.party_account_head_id, amount: grossAmount, entry_type: "credit", label: "Customer Receivable" },
            ...(deltaAccount ? [{ account_head_id: deltaAccount.id, amount: parsed.data.receipt.tds_amount || parsed.data.receipt.discount_amount, entry_type: "debit", label: deltaTreatment === "tds" ? "TDS Receivable" : "Sales Discounts" }] : [])
          ];
          if (eventId) await supabase.from("transaction_events").update({ event_date: parsed.data.receipt.received_at, reference_number: parsed.data.receipt.reference_number?.trim() || null, description, primary_journal_id: journalId }).eq("id", eventId).eq("company_id", guard.employee.company_id);
          const { error: ledgerError } = await supabase.from("ledger_entries").insert(lines.map((line) => ({ company_id: guard.employee.company_id, account_head_id: line.account_head_id, entry_type: line.entry_type, amount: Number(line.amount.toFixed(2)), is_accountable: true, source_type: "invoice_receipt", source_id: existing.id, payment_mode: parsed.data.receipt?.payment_mode, reference_number: parsed.data.receipt?.reference_number?.trim() || null, description, journal_id: journalId, journal_line: line.label, transaction_event_id: eventId, entry_date: parsed.data.receipt?.received_at, created_by: guard.employee.id })));
          if (ledgerError) return NextResponse.json({ error: ledgerError.message }, { status: 500 });
        }
        const { error: receiptError } = await supabase.from("receipts").update({ payment_mode: parsed.data.receipt.payment_mode, reference_number: parsed.data.receipt.reference_number?.trim() || null, amount: grossAmount, amount_received: parsed.data.receipt.amount_received, tds_amount: parsed.data.receipt.tds_amount, discount_amount: parsed.data.receipt.discount_amount, delta_treatment: deltaTreatment, received_at: `${parsed.data.receipt.received_at}T00:00:00Z` }).eq("id", existingReceipt.id).eq("company_id", guard.employee.company_id);
        if (receiptError) return NextResponse.json({ error: receiptError.message }, { status: 500 });
        const advanceTotal = (advanceApplications ?? []).filter((application: any) => application.journal_id).reduce((sum: number, application: any) => sum + Number(application.amount || 0), 0);
        const nextStatus = grossAmount + advanceTotal >= Number(existing.total_amount) - 0.005 ? "paid" : "sent";
        receiptStatusOverride = nextStatus;
        await supabase.from("invoices").update({ status: nextStatus }).eq("id", existing.id).eq("company_id", guard.employee.company_id);
      }
    }

    if ((parsed.data.lines || customerChanged) && !["draft", "reviewed"].includes(existing.status)) {
      return NextResponse.json({ error: "Only draft or reviewed invoices can be edited." }, { status: 400 });
    }

    if (customerChanged && existing.so_id) {
      return NextResponse.json({ error: "The customer cannot be changed on an invoice created from a sales order." }, { status: 400 });
    }

    if (parsed.data.customer_id) {
      const { data: customer, error: customerError } = await supabase
        .from("customers")
        .select("id, party_account_head_id")
        .eq("id", parsed.data.customer_id)
        .eq("company_id", guard.employee.company_id)
        .single();
      if (customerError || !customer) return NextResponse.json({ error: "Customer not found in this company." }, { status: 404 });
    }

    const { data: existingIssueLines } = await supabase
      .from("ledger_entries")
      .select("id, journal_id")
      .eq("company_id", guard.employee.company_id)
      .eq("source_type", "invoice_issued")
      .eq("source_id", params.id)
      .limit(1);

    const { data: currentLineItems } = await supabase
      .from("invoice_line_items")
      .select("description, qty, rate, gst_percent, gst_type")
      .eq("invoice_id", params.id)
      .eq("company_id", guard.employee.company_id)
      .order("id");

    if (!parsed.data.advance_application && !(parsed.data.status === "draft" && existingIssueLines?.length) && !((parsed.data.lines || customerChanged) && (receipts?.length || advanceApplications?.length))) {
      const nextCustomerId = parsed.data.customer_id ?? existing.customer_id;
      const { data: nextCustomer } = await supabase.from("customers").select("id, party_account_head_id").eq("id", nextCustomerId).eq("company_id", guard.employee.company_id).single();
      const sourceLines = parsed.data.lines ?? (currentLineItems ?? []);
      const calculated = sourceLines.map((line: any) => ({ description: line.description.trim(), ...calculateLineAmounts(line) }));
      const totals = calculated.reduce((sum: any, line: any) => ({ base: sum.base + Number(line.qty) * Number(line.rate), gst: sum.gst + Number(line.cgst_amount) + Number(line.sgst_amount) + Number(line.igst_amount), total: sum.total + Number(line.line_total) }), { base: 0, gst: 0, total: 0 });
      const nextStatus = parsed.data.status ?? existing.status;
      let issuePostings: any[] = [];
      if (nextStatus !== "draft") {
        const { data: heads } = await supabase.from("account_heads").select("id,name,type").eq("company_id", guard.employee.company_id).eq("is_active", true).in("name", ["Sales Income", "GST Payable"]);
        const sales = heads?.find((head: any) => head.name === "Sales Income" && head.type === "income");
        const gst = heads?.find((head: any) => head.name === "GST Payable" && head.type === "liability");
        if (!nextCustomer?.party_account_head_id || !sales || !gst) return NextResponse.json({ error: "Sales Income, GST Payable, or customer receivable account is missing." }, { status: 400 });
        issuePostings = [{ source_type: "invoice_issued", event_type: "invoice_issued", entry_date: parsed.data.invoice_date ?? existing.invoice_date, description: `Invoice — ${parsed.data.title ?? existing.title}`, lines: [
          { account_head_id: nextCustomer.party_account_head_id, amount: Number(totals.total.toFixed(2)), entry_type: "debit", label: "Customer Receivable" },
          { account_head_id: sales.id, amount: Number(totals.base.toFixed(2)), entry_type: "credit", label: "Sales Income" },
          { account_head_id: gst.id, amount: Number(totals.gst.toFixed(2)), entry_type: "credit", label: "GST Payable" }
        ] }];
      }
      const { data: atomicResult, error: atomicError } = await supabase.rpc("post_atomic_document_operation", {
        p_operation: "sales_invoice_edit", p_company_id: guard.employee.company_id, p_actor_employee_id: guard.employee.id, p_document_id: params.id,
        p_payload: { customer_id: parsed.data.customer_id, invoice_number: parsed.data.invoice_number, title: parsed.data.title, invoice_date: parsed.data.invoice_date, status: receiptStatusOverride ?? parsed.data.status, base_amount: Number(totals.base.toFixed(2)), gst_amount: Number(totals.gst.toFixed(2)), total_amount: Number(totals.total.toFixed(2)), attachment_path: parsed.data.attachment_path, attachment_name: parsed.data.attachment_name },
        p_lines: calculated, p_issue_postings: issuePostings
      });
      if (atomicError) return NextResponse.json({ error: atomicError.message }, { status: 500 });
      if (parsed.data.invoice_number !== undefined) {
        const { error: numberError } = await supabase.from("invoices").update({ invoice_number: parsed.data.invoice_number.trim() }).eq("id", params.id).eq("company_id", guard.employee.company_id);
        if (numberError) return NextResponse.json({ error: numberError.message }, { status: 400 });
      }
      const [{ data: updatedInvoice }, { data: updatedLines }] = await Promise.all([
        supabase.from("invoices").select("*").eq("id", params.id).eq("company_id", guard.employee.company_id).single(),
        supabase.from("invoice_line_items").select("*").eq("invoice_id", params.id).eq("company_id", guard.employee.company_id).order("id")
      ]);
      return NextResponse.json({ invoice: updatedInvoice, lineItems: updatedLines ?? [] });
    }

    if ((parsed.data.lines || customerChanged) && existing.status === "reviewed" && existingIssueLines?.length) {
      if (receipts?.length || advanceApplications?.length) {
        return NextResponse.json({ error: "Line items cannot be changed after a receipt or advance has been posted against this invoice." }, { status: 400 });
      }
    }

    const updates: Record<string, any> = {};

    if (parsed.data.title !== undefined) updates.title = parsed.data.title;
    if (parsed.data.invoice_number !== undefined) updates.invoice_number = parsed.data.invoice_number.trim();
    if (parsed.data.customer_id !== undefined) updates.customer_id = parsed.data.customer_id;
    if (parsed.data.invoice_date !== undefined) updates.invoice_date = parsed.data.invoice_date;
    if (parsed.data.status || receiptStatusOverride) {
      updates.status = receiptStatusOverride ?? parsed.data.status;
      if (parsed.data.status === "sent") {
        updates.sent_at = new Date().toISOString();
      }
    }

    if (parsed.data.attachment_path !== undefined) updates.attachment_path = parsed.data.attachment_path?.trim() || null;
    if (parsed.data.attachment_name !== undefined) updates.attachment_name = parsed.data.attachment_name?.trim() || null;

    if (parsed.data.lines && parsed.data.lines.length) {
      const lineItems = parsed.data.lines.map((line) => {
        const amounts = calculateLineAmounts(line);
        return {
          invoice_id: params.id,
          company_id: guard.employee.company_id,
          description: line.description.trim(),
          qty: amounts.qty,
          rate: amounts.rate,
          gst_percent: amounts.gst_percent,
          gst_type: amounts.gst_type,
          cgst_amount: amounts.cgst_amount,
          sgst_amount: amounts.sgst_amount,
          igst_amount: amounts.igst_amount,
          line_total: amounts.line_total
        };
      });

      const totals = lineItems.reduce(
        (acc: any, line: any) => {
          acc.base += Number(line.qty || 0) * Number(line.rate || 0);
          acc.gst += Number(line.cgst_amount || 0) + Number(line.sgst_amount || 0) + Number(line.igst_amount || 0);
          acc.total += Number(line.line_total || 0);
          return acc;
        },
        { base: 0, gst: 0, total: 0 }
      );

      Object.assign(updates, {
        base_amount: Number(totals.base.toFixed(2)),
        gst_amount: Number(totals.gst.toFixed(2)),
        total_amount: Number(totals.total.toFixed(2))
      });

      await supabase.from("invoice_line_items").delete().eq("invoice_id", params.id).eq("company_id", guard.employee.company_id);
      const { data: updatedLines, error: insertError } = await supabase.from("invoice_line_items").insert(lineItems).select();
      if (insertError) return NextResponse.json({ error: insertError.message }, { status: 500 });

      const { data: invoice, error: invoiceError } = await supabase
        .from("invoices")
        .update(updates)
        .eq("id", params.id)
        .eq("company_id", guard.employee.company_id)
        .select("*")
        .single();

      if (invoiceError) {
        if (invoiceError.code === "PGRST116") return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
        return NextResponse.json({ error: invoiceError.message }, { status: 500 });
      }

      if (parsed.data.invoice_date) await syncInvoiceJournalDates(supabase, guard.employee.company_id, params.id, parsed.data.invoice_date);
      if (existingIssueLines?.[0]?.journal_id) {
        const result = await syncInvoiceIssuedJournal(supabase, guard.employee.company_id, invoice, existingIssueLines[0].journal_id);
        if (result.error) return NextResponse.json({ error: result.error }, { status: 500 });
      }
      if (parsed.data.advance_application) {
        const result = await updateAdvanceApplication(supabase, guard.employee.company_id, guard.employee.id, invoice, parsed.data.advance_application);
        if (result.error) return NextResponse.json({ error: result.error }, { status: result.status || 400 });
      }
      if (invoice.status !== "draft") {
        const result = await finalizeInvoicePosting(supabase, guard.employee.company_id, guard.employee.id, invoice);
        if (result.error) return NextResponse.json({ error: result.error }, { status: result.status || 500 });
      }

      return NextResponse.json({ invoice: parsed.data.advance_application ? (await supabase.from("invoices").select("*").eq("id", params.id).single()).data : invoice, lineItems: updatedLines ?? [] });
    }

    if (Object.keys(updates).length) {
      const { data: invoice, error: invoiceError } = await supabase
        .from("invoices")
        .update(updates)
        .eq("id", params.id)
        .eq("company_id", guard.employee.company_id)
        .select("*")
        .single();

      if (invoiceError) {
        if (invoiceError.code === "PGRST116") return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
        return NextResponse.json({ error: invoiceError.message }, { status: 500 });
      }

      const { data: lineItems, error: lineError } = await supabase
        .from("invoice_line_items")
        .select("*")
        .eq("invoice_id", params.id)
        .eq("company_id", guard.employee.company_id)
        .order("id", { ascending: true });

      if (lineError) return NextResponse.json({ error: lineError.message }, { status: 500 });
      if (parsed.data.invoice_date) await syncInvoiceJournalDates(supabase, guard.employee.company_id, params.id, parsed.data.invoice_date);
      if (existingIssueLines?.[0]?.journal_id && customerChanged) {
        const result = await syncInvoiceIssuedJournal(supabase, guard.employee.company_id, invoice, existingIssueLines[0].journal_id);
        if (result.error) return NextResponse.json({ error: result.error }, { status: 500 });
      }
      if (parsed.data.advance_application) {
        const result = await updateAdvanceApplication(supabase, guard.employee.company_id, guard.employee.id, invoice, parsed.data.advance_application);
        if (result.error) return NextResponse.json({ error: result.error }, { status: result.status || 400 });
      }
      if (invoice.status !== "draft") {
        const result = await finalizeInvoicePosting(supabase, guard.employee.company_id, guard.employee.id, invoice);
        if (result.error) return NextResponse.json({ error: result.error }, { status: result.status || 500 });
      }

      return NextResponse.json({ invoice: parsed.data.advance_application ? (await supabase.from("invoices").select("*").eq("id", params.id).single()).data : invoice, lineItems: lineItems ?? [] });
    }

    return NextResponse.json({ error: "No valid update fields supplied" }, { status: 400 });
  } catch (error) {
    return error as Response;
  }
}

export async function DELETE(_request: Request, { params }: { params: { id: string } }) {
  try {
    const guard = await requireOperations("operations_sales_invoices");
    const supabase = createClient();
    const { data: invoice, error: invoiceError } = await supabase
      .from("invoices")
      .select("id, status, so_id, created_by")
      .eq("id", params.id)
      .eq("company_id", guard.employee.company_id)
      .single();
    if (invoiceError || !invoice) return NextResponse.json({ error: "Invoice not found." }, { status: 404 });
    const [{ data: receipts }, { data: advances }, { data: issueEntries }] = await Promise.all([
      supabase.from("receipts").select("id").eq("company_id", guard.employee.company_id).eq("invoice_id", params.id).limit(1),
      supabase.from("customer_advance_applications").select("id").eq("company_id", guard.employee.company_id).eq("invoice_id", params.id).limit(1),
      supabase.from("ledger_entries").select("journal_id, transaction_event_id").eq("company_id", guard.employee.company_id).eq("source_type", "invoice_issued").eq("source_id", params.id)
    ]);
    if (!canEditInvoices(guard.employee as any)) {
      return NextResponse.json({ error: "The Edit invoices permission is required." }, { status: 403 });
    }
    if (!isFinanceManager(guard.employee as any) && (invoice.status === "paid" || invoice.created_by !== guard.employee.id)) {
      return NextResponse.json({ error: "Only the creator may delete an unpaid invoice. Paid or applied invoices require a finance manager." }, { status: 403 });
    }
    if (receipts?.length || advances?.length) {
      return NextResponse.json({ error: "This invoice cannot be deleted because a receipt or customer advance has been posted against it." }, { status: 400 });
    }

    const journalIds = [...new Set((issueEntries || []).map((entry: any) => entry.journal_id).filter(Boolean))];
    const eventIds = [...new Set((issueEntries || []).map((entry: any) => entry.transaction_event_id).filter(Boolean))];
    const attachmentRefs = (await Promise.all(journalIds.map((journalId) => collectTransactionAttachmentRefs(supabase, guard.employee.company_id, journalId)))).flat();
    if (journalIds.length) {
      const { error } = await supabase.from("ledger_entries").delete().eq("company_id", guard.employee.company_id).in("journal_id", journalIds);
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    }
    if (eventIds.length) await supabase.from("transaction_events").delete().eq("company_id", guard.employee.company_id).in("id", eventIds);
    if (invoice.so_id) await supabase.from("sales_orders").update({ status: "created" }).eq("id", invoice.so_id).eq("company_id", guard.employee.company_id);

    const { error: deleteError } = await supabase.from("invoices").delete().eq("id", params.id).eq("company_id", guard.employee.company_id);
    if (deleteError) return NextResponse.json({ error: deleteError.message }, { status: 500 });
    await removeUnreferencedAttachments(supabase, guard.employee.company_id, attachmentRefs);
    return NextResponse.json({ success: true });
  } catch (error) {
    return error as Response;
  }
}

async function finalizeInvoicePosting(supabase: ReturnType<typeof createClient>, companyId: string, employeeId: string, invoice: any) {
  const issue = await ensureInvoiceIssuedJournal(supabase, { companyId, invoice, createdBy: employeeId });
  if (issue.error) return { error: issue.error.message || "Could not post the invoice journal.", status: 500 };

  return postPendingAdvanceApplications(supabase, companyId, employeeId, invoice);
}

async function syncInvoiceJournalDates(supabase: ReturnType<typeof createClient>, companyId: string, invoiceId: string, invoiceDate: string) {
  const { error: issueError } = await supabase
    .from("ledger_entries")
    .update({ entry_date: invoiceDate })
    .eq("company_id", companyId)
    .eq("source_type", "invoice_issued")
    .eq("source_id", invoiceId);
  if (issueError) throw new Error(issueError.message);
}

async function syncInvoiceIssuedJournal(supabase: ReturnType<typeof createClient>, companyId: string, invoice: any, journalId: string) {
  const [{ data: customer, error: customerError }, { data: heads, error: headsError }] = await Promise.all([
    supabase.from("customers").select("party_account_head_id").eq("id", invoice.customer_id).eq("company_id", companyId).single(),
    supabase.from("account_heads").select("id, name, type").eq("company_id", companyId).eq("is_active", true).in("name", ["Sales Income", "GST Payable"])
  ]);
  if (customerError || !customer?.party_account_head_id) return { error: customerError?.message || "Customer receivable account is missing." };
  if (headsError) return { error: headsError.message };

  const sales = heads?.find((head: any) => head.name === "Sales Income" && head.type === "income");
  const gst = heads?.find((head: any) => head.name === "GST Payable" && head.type === "liability");
  if (!sales || !gst) return { error: "Sales Income or GST Payable account is missing." };

  const updates = [
    { label: "Customer Receivable", account_head_id: customer.party_account_head_id, entry_type: "debit", amount: Number(invoice.total_amount), description: `Invoice ${invoice.invoice_number} — Customer receivable` },
    { label: "Sales Income", account_head_id: sales.id, entry_type: "credit", amount: Number(invoice.base_amount), description: `Invoice ${invoice.invoice_number} — Sales Income` },
    { label: "GST Payable", account_head_id: gst.id, entry_type: "credit", amount: Number(invoice.gst_amount), description: `Invoice ${invoice.invoice_number} — GST Payable` }
  ];

  for (const line of updates) {
    const { error } = await supabase.from("ledger_entries").update({
      account_head_id: line.account_head_id,
      entry_type: line.entry_type,
      amount: Number(line.amount.toFixed(2)),
      description: line.description,
      entry_date: invoice.invoice_date
    }).eq("company_id", companyId).eq("journal_id", journalId).eq("journal_line", line.label);
    if (error) return { error: error.message };
  }

  await supabase.from("transaction_events").update({
    event_date: invoice.invoice_date,
    description: `Invoice ${invoice.invoice_number}`
  }).eq("company_id", companyId).eq("primary_journal_id", journalId);
  return {};
}
