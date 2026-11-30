import { NextResponse } from "next/server";
import { z } from "zod";
import { requirePayments } from "@/lib/auth-guard";
import { createClient } from "@/lib/supabase/server";

const Schema = z.object({
  advance_id: z.string().uuid().optional(),
  payment_mode: z.enum(["cash", "cheque", "bank_transfer"]),
  amount: z.coerce.number().positive(),
  received_at: z.string().date(),
  reference_number: z.string().trim().max(200).optional().or(z.literal("")),
  payment_comment: z.string().trim().max(1000).optional().or(z.literal("")),
});

async function execute(request: Request, invoiceId: string, edit: boolean) {
  const guard = await requirePayments("finance_receive_payments");
  const parsed = Schema.safeParse(await request.json());
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  if (edit && !parsed.data.advance_id) return NextResponse.json({ error: "The advance to edit was not specified." }, { status: 400 });

  const supabase = createClient();
  const rpcName = edit ? "edit_invoice_advance_payment_atomic" : "record_invoice_advance_payment_atomic";
  const args = edit
    ? {
        p_company_id: guard.employee.company_id,
        p_actor_employee_id: guard.employee.id,
        p_invoice_id: invoiceId,
        p_advance_id: parsed.data.advance_id,
        p_payment_mode: parsed.data.payment_mode,
        p_amount: parsed.data.amount,
        p_received_at: parsed.data.received_at,
        p_reference_number: parsed.data.reference_number || null,
        p_payment_comment: parsed.data.payment_comment || null,
      }
    : {
        p_company_id: guard.employee.company_id,
        p_actor_employee_id: guard.employee.id,
        p_invoice_id: invoiceId,
        p_payment_mode: parsed.data.payment_mode,
        p_amount: parsed.data.amount,
        p_received_at: parsed.data.received_at,
        p_reference_number: parsed.data.reference_number || null,
        p_payment_comment: parsed.data.payment_comment || null,
      };
  const { data, error } = await supabase.rpc(rpcName, args);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json(data, { status: edit ? 200 : 201 });
}

export async function POST(request: Request, { params }: { params: { id: string } }) {
  try {
    return await execute(request, params.id, false);
  } catch (error) {
    return error instanceof Response ? error : NextResponse.json({ error: "Could not record the invoice advance." }, { status: 500 });
  }
}

export async function PATCH(request: Request, { params }: { params: { id: string } }) {
  try {
    return await execute(request, params.id, true);
  } catch (error) {
    return error instanceof Response ? error : NextResponse.json({ error: "Could not edit the invoice advance." }, { status: 500 });
  }
}
