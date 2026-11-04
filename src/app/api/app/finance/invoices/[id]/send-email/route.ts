import { NextResponse } from "next/server";
import { z } from "zod";
import { requireOperations } from "@/lib/auth-guard";
import { createClient } from "@/lib/supabase/server";
import { isCompanyNotificationEnabled } from "@/lib/notifications";
import { emailTemplates } from "@/lib/resend";
import { sendLoggedTenantEmail } from "@/lib/email-log";
import { buildInvoicePdf } from "@/lib/invoice-pdf";

const NOTIFICATION_TYPE = "sales_invoice_email_send";
const REPLY_TO = "operations@tracksoftsolutions.com";
const SendSchema = z.object({ sendCopy: z.boolean().default(false), invoiceVariant: z.enum(["full", "adjusted"]).default("full") });

export async function POST(request: Request, { params }: { params: { id: string } }) {
  try {
    const guard = await requireOperations("operations_sales_invoices");
    const parsed = SendSchema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) return NextResponse.json({ error: "Invalid email options." }, { status: 400 });
    if (!(await isCompanyNotificationEnabled(guard.employee.company_id, NOTIFICATION_TYPE))) {
      return NextResponse.json({ error: "Sending sales invoices by email is disabled in Notification Settings." }, { status: 403 });
    }

    const supabase = createClient();
    const [{ data: invoice, error: invoiceError }, { data: lineItems, error: lineError }, { data: company, error: companyError }, { data: advanceApplications, error: advanceError }] = await Promise.all([
      supabase.from("invoices").select("id, title, invoice_number, invoice_date, total_amount, customer:customers(id, name, contact_person, contact_email)").eq("id", params.id).eq("company_id", guard.employee.company_id).single(),
      supabase.from("invoice_line_items").select("description, qty, rate, gst_percent, cgst_amount, sgst_amount, igst_amount, line_total").eq("invoice_id", params.id).eq("company_id", guard.employee.company_id).order("id", { ascending: true }),
      supabase.from("companies").select("name, logo_url, resend_enabled, resend_api_key_encrypted, resend_from_name, resend_from_email, resend_reply_to, resend_domain_verified").eq("id", guard.employee.company_id).single(),
      supabase.from("customer_advance_applications").select("amount, journal_id").eq("company_id", guard.employee.company_id).eq("invoice_id", params.id)
    ]);

    if (invoiceError || !invoice) return NextResponse.json({ error: "Sales invoice not found." }, { status: 404 });
    if (lineError || !lineItems) return NextResponse.json({ error: "Could not load sales invoice line items." }, { status: 500 });
    if (companyError || !company) return NextResponse.json({ error: "Company not found." }, { status: 404 });
    if (advanceError) return NextResponse.json({ error: advanceError.message }, { status: 500 });

    const customer = Array.isArray(invoice.customer) ? invoice.customer[0] : invoice.customer;
    if (!customer?.contact_email) return NextResponse.json({ error: "The customer does not have a contact email address." }, { status: 400 });
    const totals = lineItems.reduce((acc, line) => ({
      base: acc.base + Number(line.qty ?? 0) * Number(line.rate ?? 0),
      cgst: acc.cgst + Number(line.cgst_amount ?? 0),
      sgst: acc.sgst + Number(line.sgst_amount ?? 0),
      igst: acc.igst + Number(line.igst_amount ?? 0),
      total: acc.total + Number(line.line_total ?? 0)
    }), { base: 0, cgst: 0, sgst: 0, igst: 0, total: 0 });
    const advanceApplied = (advanceApplications || []).reduce((sum: number, application: any) => sum + Number(application.amount || 0), 0);
    if (parsed.data.invoiceVariant === "adjusted" && advanceApplied <= 0) return NextResponse.json({ error: "No advance has been applied to this invoice." }, { status: 400 });
    const displayedTotal = parsed.data.invoiceVariant === "adjusted" ? Math.max(0, totals.total - advanceApplied) : totals.total;
    const template = emailTemplates.salesInvoice({
      companyName: company.name,
      logoUrl: company.logo_url,
      recipientName: customer.contact_person || customer.name,
      documentNumber: invoice.invoice_number,
      title: invoice.title,
      date: new Intl.DateTimeFormat("en-IN", { dateStyle: "long" }).format(new Date(invoice.invoice_date)),
      lineItems: lineItems.map((line) => ({ description: line.description, qty: Number(line.qty), rate: Number(line.rate), gstPercent: Number(line.gst_percent), total: Number(line.line_total) })),
      baseTotal: totals.base,
      cgstTotal: totals.cgst,
      sgstTotal: totals.sgst,
      igstTotal: totals.igst,
      grandTotal: displayedTotal,
      advanceApplied: parsed.data.invoiceVariant === "adjusted" ? advanceApplied : undefined,
      balanceDue: displayedTotal
    });
    const invoicePdf = buildInvoicePdf({
      companyName: company.name,
      customerName: customer.name,
      invoiceNumber: invoice.invoice_number,
      title: invoice.title,
      invoiceDate: new Intl.DateTimeFormat("en-IN", { dateStyle: "long" }).format(new Date(invoice.invoice_date)),
      lines: lineItems.map((line) => ({
        description: line.description,
        qty: Number(line.qty),
        rate: Number(line.rate),
        gstPercent: Number(line.gst_percent),
        total: Number(line.line_total)
      })),
      baseTotal: totals.base,
      gstTotal: totals.cgst + totals.sgst + totals.igst,
      grandTotal: displayedTotal,
      advanceApplied: parsed.data.invoiceVariant === "adjusted" ? advanceApplied : undefined,
      balanceDue: displayedTotal
    });
    const result = await sendLoggedTenantEmail(company, {
      to: customer.contact_email,
      bcc: parsed.data.sendCopy && guard.user.email ? [guard.user.email] : undefined,
      replyTo: REPLY_TO,
      attachments: [{ filename: `${invoice.invoice_number}${parsed.data.invoiceVariant === "adjusted" ? "-adjusted" : ""}.pdf`, content: invoicePdf }],
      ...template
    }, {
      companyId: guard.employee.company_id,
      employeeId: guard.employee.id,
      documentType: "sales_invoice",
      documentId: params.id,
      notificationType: NOTIFICATION_TYPE
    });
    if (result.error) return NextResponse.json({ error: result.error.message }, { status: 502 });
    return NextResponse.json({ sent: true, to: customer.contact_email });
  } catch (error) {
    return error instanceof Response ? error : NextResponse.json({ error: "Could not send sales invoice email." }, { status: 500 });
  }
}
