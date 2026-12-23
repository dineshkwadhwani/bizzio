import Link from "next/link";
import { Plus } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { FinanceDocumentList } from "@/components/finance/FinanceDocumentList";
import { isFinanceManager } from "@/lib/transaction-access";

export const revalidate = 0;

export default async function QuotationsPage() {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: employee } = await supabase
    .from("employees")
    .select("company_id, is_sales, is_finance, permission_overrides, permission_templates(toggles)")
    .eq("user_id", user?.id)
    .single();
  const financeManager = isFinanceManager(employee);

  if (!employee || (!employee.is_sales && !financeManager)) {
    return (
      <div className="card">
        <h1 className="text-2xl font-bold text-ink-900">Quotations</h1>
        <p className="mt-2 text-sm text-red-600">Finance access is required to manage quotations.</p>
      </div>
    );
  }

  const [{ data: quotations }, { data: customers }] = await Promise.all([supabase
    .from("quotations")
    .select("*, customer:customers(id, name), line_items:quotation_line_items(line_total)")
    .eq("company_id", employee.company_id)
    .order("created_at", { ascending: false }), supabase
    .from("customers")
    .select("id, name")
    .eq("company_id", employee.company_id)
    .order("name", { ascending: true })]);
  const quotationRows = (quotations ?? []).map((quotation) => ({
    ...quotation,
    total_amount: quotation.line_items.reduce(
      (total: number, line: { line_total: number | string | null }) => total + Number(line.line_total || 0),
      0
    )
  }));

  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-ink-900">Quotations</h1>
        {employee.is_sales && <Link href="/app/finance/quotations/new" className="btn-primary">
          <Plus size={16} className="mr-2" /> Create Quotation
        </Link>}
      </div>

      <FinanceDocumentList kind="quotation" rows={quotationRows} parties={customers ?? []} />
    </div>
  );
}
