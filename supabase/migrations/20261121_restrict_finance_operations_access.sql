-- Restrict who can read and write finance and operations data straight through
-- the database (step 2 of the database access hardening).
--
-- Until now every finance and operations table had one policy: "any signed-in
-- user of the company may read and write everything". The app checks the right
-- capability in each screen and API, but anyone with a login could call the
-- database directly and read the ledger, bank statements, salaries, invoices,
-- customers and vendors, or change them.
--
-- After this migration a person can use these tables only if they are an active
-- employee holding the access the app already requires:
--
--   Finance data (ledger entries, transaction events and their attachments, bank
--   statement imports and rows, expense payments, standalone receipts, salary
--   payments):
--     Finance, Operations, the Expense-processing switch or the Payroll switch.
--   Operations documents (vendors, purchase orders, sales orders, invoices,
--   purchase invoices, receipts, advances, payments on documents and their line
--   items and attachments):
--     Finance or Operations.
--   Sales documents (quotations and their lines, customers, document numbering):
--     Finance, Operations or Sales.
--
-- The company admin can READ these tables (the admin dashboard needs invoices)
-- but cannot write them. The platform admin can do everything. An employee can
-- still read their own salary payments and the payment on their own expense claim.
-- Audit logs and platform payments become read-only for company admins; only
-- the server writes them. Company feature overrides can be written only by the
-- platform admin.
--
-- The server (service role) is unaffected. Re-runnable.
-- HR data (attendance, leave, timesheets, expense claims, employee documents,
-- leads) is NOT changed here; that is the next step.

begin;

-- Is the signed-in user an active employee holding at least one of these accesses?
-- Template switches can be overridden per employee, exactly as the app does.
create or replace function auth_has_access(caps text[])
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (
    select 1
    from employees e
    left join permission_templates pt on pt.id = e.permission_template_id
    where e.user_id = auth.uid()
      and e.status = 'active'
      and e.left_at is null
      and (
        ('finance' = any(caps) and coalesce(e.is_finance, false))
        or ('operations' = any(caps) and coalesce(e.is_operations, false))
        or ('sales' = any(caps) and coalesce(e.is_sales, false))
        or ('expense' = any(caps) and coalesce(coalesce(e.permission_overrides ->> 'access_expense', pt.toggles ->> 'access_expense')::boolean, false))
        or ('payroll' = any(caps) and coalesce(coalesce(e.permission_overrides ->> 'access_payroll', pt.toggles ->> 'access_payroll')::boolean, false))
      )
  );
$$;

create or replace function auth_employee_row_id()
returns uuid
language sql
security definer
stable
set search_path = public
as $$
  select id from employees where user_id = auth.uid() limit 1;
$$;

-- Replace the single "everyone in the company" policy on each table.
do $$
declare
  spec record;
  pol record;
  caps text;
begin
  for spec in
    select * from (values
      ('ledger_entries', 'finance,operations,expense,payroll'),
      ('transaction_events', 'finance,operations,expense,payroll'),
      ('transaction_event_attachments', 'finance,operations,expense,payroll'),
      ('bank_statement_imports', 'finance,operations,expense,payroll'),
      ('bank_statement_rows', 'finance,operations,expense,payroll'),
      ('expense_payments', 'finance,operations,expense,payroll'),
      ('standalone_receipts', 'finance,operations,expense,payroll'),
      ('salary_payments', 'finance,operations,expense,payroll'),
      ('vendors', 'finance,operations'),
      ('purchase_orders', 'finance,operations'),
      ('po_line_items', 'finance,operations'),
      ('sales_orders', 'finance,operations'),
      ('so_line_items', 'finance,operations'),
      ('invoices', 'finance,operations'),
      ('invoice_line_items', 'finance,operations'),
      ('invoice_attachments', 'finance,operations'),
      ('purchase_invoices', 'finance,operations'),
      ('purchase_invoice_line_items', 'finance,operations'),
      ('purchase_invoice_payments', 'finance,operations'),
      ('purchase_order_payments', 'finance,operations'),
      ('receipts', 'finance,operations'),
      ('customer_advances', 'finance,operations'),
      ('customer_advance_applications', 'finance,operations'),
      ('quotations', 'finance,operations,sales'),
      ('quotation_line_items', 'finance,operations,sales'),
      ('customers', 'finance,operations,sales'),
      ('document_sequences', 'finance,operations,sales')
    ) as v(tbl, capabilities)
  loop
    caps := 'array[' || (select string_agg(quote_literal(c), ',') from unnest(string_to_array(spec.capabilities, ',')) as c) || ']';
    for pol in select policyname from pg_policies where schemaname = 'public' and tablename = spec.tbl loop
      execute format('drop policy %I on %I', pol.policyname, spec.tbl);
    end loop;
    execute format($p$
      create policy %1$s_read on %1$I for select
      using (auth_role() = 'superadmin' or (company_id = auth_company_id() and (auth_role() = 'company_admin' or (select auth_has_access(%2$s)))))
    $p$, spec.tbl, caps);
    execute format($p$
      create policy %1$s_write on %1$I for all
      using (auth_role() = 'superadmin' or (company_id = auth_company_id() and (select auth_has_access(%2$s))))
      with check (auth_role() = 'superadmin' or (company_id = auth_company_id() and (select auth_has_access(%2$s))))
    $p$, spec.tbl, caps);
  end loop;
end $$;

-- Employees can read their own salary payments and the payment on their own claim.
create policy salary_payments_own_read on salary_payments for select
  using (company_id = auth_company_id() and employee_id = (select auth_employee_row_id()));
create policy expense_payments_own_read on expense_payments for select
  using (company_id = auth_company_id() and claim_id in (select id from expense_claims where employee_id = (select auth_employee_row_id())));

-- Server-written tables: company admins may read, nobody writes through the database.
do $$
declare
  t text;
  pol record;
begin
  foreach t in array array['audit_logs', 'payments'] loop
    for pol in select policyname from pg_policies where schemaname = 'public' and tablename = t loop
      execute format('drop policy %I on %I', pol.policyname, t);
    end loop;
    execute format($p$
      create policy %1$s_read on %1$I for select
      using (auth_role() = 'superadmin' or (auth_role() = 'company_admin' and company_id = auth_company_id()))
    $p$, t);
  end loop;
end $$;

-- Company feature overrides: everyone in the company reads (the menus use them),
-- only the platform admin writes.
do $$
declare
  pol record;
begin
  for pol in select policyname from pg_policies where schemaname = 'public' and tablename = 'company_feature_overrides' loop
    execute format('drop policy %I on company_feature_overrides', pol.policyname);
  end loop;
end $$;
create policy company_feature_overrides_read on company_feature_overrides for select
  using (auth_role() = 'superadmin' or company_id = auth_company_id());
create policy company_feature_overrides_write on company_feature_overrides for all
  using (auth_role() = 'superadmin') with check (auth_role() = 'superadmin');

commit;

-- VERIFY (read-only): every table above should show a *_read and a *_write policy
-- (audit_logs and payments only *_read; salary_payments and expense_payments also *_own_read):
--   select tablename, policyname, cmd from pg_policies
--   where schemaname = 'public' and tablename in ('ledger_entries','invoices','vendors','customers','salary_payments','expense_payments','audit_logs','payments','company_feature_overrides')
--   order by tablename, policyname;
--
-- ROLLBACK, if a screen breaks and you need the old behaviour back while we fix it:
--   run supabase/rollbacks/20261121_rollback_finance_operations_access.sql (kept outside the migrations folder on purpose)
