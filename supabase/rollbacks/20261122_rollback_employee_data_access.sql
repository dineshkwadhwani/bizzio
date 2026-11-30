-- Rollback for 20261122_restrict_employee_data_access.sql.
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
    'attendance', 'leave_requests', 'leave_balances', 'timesheets', 'timesheet_entries', 'expense_claims',
    'expense_line_items', 'approval_steps', 'employee_documents', 'dcr_leads', 'dcr_interactions'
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
