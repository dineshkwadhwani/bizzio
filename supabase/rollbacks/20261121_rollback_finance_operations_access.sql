-- Rollback for 20261121_restrict_finance_operations_access.sql.
-- Puts back the original policy on each table: every signed-in user of the
-- company can read and write. Use only to recover quickly if a screen breaks
-- after the migration; the data is exposed again until the issue is fixed and
-- the migration is re-run. Kept outside supabase/migrations on purpose.

begin;

do $$
declare
  t text;
  pol record;
begin
  foreach t in array array[
    'ledger_entries', 'transaction_events', 'transaction_event_attachments', 'bank_statement_imports', 'bank_statement_rows',
    'expense_payments', 'standalone_receipts', 'salary_payments', 'vendors', 'purchase_orders', 'po_line_items', 'sales_orders',
    'so_line_items', 'invoices', 'invoice_line_items', 'invoice_attachments', 'purchase_invoices', 'purchase_invoice_line_items',
    'purchase_invoice_payments', 'purchase_order_payments', 'receipts', 'customer_advances', 'customer_advance_applications',
    'quotations', 'quotation_line_items', 'customers', 'document_sequences', 'audit_logs', 'payments', 'company_feature_overrides'
  ] loop
    for pol in select policyname from pg_policies where schemaname = 'public' and tablename = t loop
      execute format('drop policy %I on %I', pol.policyname, t);
    end loop;
    execute format($p$
      create policy tenant_isolation_%1$s on %1$I
      using (auth_role() = 'superadmin' or company_id = auth_company_id())
      with check (auth_role() = 'superadmin' or company_id = auth_company_id())
    $p$, t);
  end loop;
end $$;

commit;
