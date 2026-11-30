-- Restrict who can read and write employee data straight through the database
-- (step 3 of the database access hardening).
--
-- Until now attendance, leave, timesheets, expense claims, approval steps,
-- employee documents (Aadhaar, PAN) and sales leads each had one policy: "any
-- signed-in user of the company may read and write everything". Anyone with a
-- login could read a colleague's leave or documents, approve their own leave by
-- editing the row, or edit anyone's attendance.
--
-- After this migration:
--
-- READ. The app already limits these to: yourself; for a manager, the people who
-- report to you (any depth); for a director or the CEO, everyone; the company
-- admin, everyone. The database now enforces the same. In addition:
--   * expense claims (and their lines, steps) are readable by people who process
--     claims (Finance, or the Expense-processing switch);
--   * people who run payroll (Finance, or the Payroll switch) can read everyone's
--     attendance and leave, which payroll needs to count paid days;
--   * leads and call interactions are readable by anyone with the "view all
--     leads" permission, as the app does;
--   * employee documents are readable only by the employee and the company admin.
--
-- WRITE. An employee can change only their own rows, and only while they are
-- still drafts or open. Approvals, status changes and payments happen only on
-- the server:
--   * attendance: own check-in and check-out; no deletes;
--   * leave requests: an employee can only submit one (the CEO's own leave is
--     recorded as approved, as today); nothing else, no edits or deletes;
--   * leave balances: server only;
--   * timesheets: own, draft or rejected, and they can only be moved to draft or
--     submitted; entries only while the timesheet is a draft;
--   * expense claims: own, draft or rejected, and only moved to draft or
--     submitted (the CEO's own claim goes straight to ready for payment); an
--     unpaid claim can be deleted by its owner; claim lines are written by the
--     server; people who process claims can update claims and steps;
--   * approval steps: an employee can only create the pending step for their own
--     request; deciding is server only;
--   * leads and interactions: own only;
--   * employee documents: the employee (own) or the company admin.
--
-- The server (service role) is unaffected. Re-runnable.
-- Salary and bank details on the employee record are NOT changed here.
--
-- >>> Deploy the matching code first (timesheet and leave routes, expense line
-- >>> items); it works with or without this migration. <<<

begin;

create or replace function auth_employee_row_id()
returns uuid
language sql
security definer
stable
set search_path = public
as $$
  select id from employees where user_id = auth.uid() limit 1;
$$;

create or replace function auth_hierarchy_role()
returns text
language sql
security definer
stable
set search_path = public
as $$
  select coalesce(e.hierarchy_role, case when e.is_manager or e.is_director then 'manager' else 'employee' end)
  from employees e
  where e.user_id = auth.uid() and e.status = 'active' and e.left_at is null
  limit 1;
$$;

-- Exactly the app's report scope: yourself, your reports (managers), everyone
-- (directors and the CEO), everyone in the company (company admin).
create or replace function auth_can_see_employee(target uuid)
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select
    auth_role() = 'superadmin'
    or exists (
      select 1
      from employees t
      where t.id = target
        and (
          (auth_role() = 'company_admin' and t.company_id = auth_company_id())
          or exists (
            select 1
            from employees me
            where me.user_id = auth.uid()
              and me.status = 'active'
              and me.left_at is null
              and me.company_id = t.company_id
              and (
                me.id = t.id
                or coalesce(me.hierarchy_role, 'employee') in ('director', 'ceo')
                or (coalesce(me.hierarchy_role, case when me.is_manager or me.is_director then 'manager' else 'employee' end) = 'manager'
                    and is_subordinate_of(t.id, me.id))
              )
          )
        )
    );
$$;

-- A template switch or permission, with the employee's own override winning.
create or replace function auth_has_toggle(toggle_key text)
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select coalesce((
    select coalesce(e.permission_overrides ->> toggle_key, pt.toggles ->> toggle_key)::boolean
    from employees e
    left join permission_templates pt on pt.id = e.permission_template_id
    where e.user_id = auth.uid() and e.status = 'active' and e.left_at is null
    limit 1
  ), false);
$$;

-- People who process expense claims: Finance, or the Expense-processing switch.
create or replace function auth_processes_claims()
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
    where e.user_id = auth.uid() and e.status = 'active' and e.left_at is null
      and (coalesce(e.is_finance, false)
        or coalesce(coalesce(e.permission_overrides ->> 'access_expense', pt.toggles ->> 'access_expense')::boolean, false))
  );
$$;

-- People who run payroll: Finance, or the Payroll switch. Payroll reads everyone's
-- attendance and approved leave to count paid days.
create or replace function auth_processes_payroll()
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
    where e.user_id = auth.uid() and e.status = 'active' and e.left_at is null
      and (coalesce(e.is_finance, false)
        or coalesce(coalesce(e.permission_overrides ->> 'access_payroll', pt.toggles ->> 'access_payroll')::boolean, false))
  );
$$;

create or replace function approval_entity_owner_is_me(entity_kind text, entity_uuid uuid)
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select case entity_kind
    when 'leave_request' then exists (select 1 from leave_requests where id = entity_uuid and employee_id = auth_employee_row_id())
    when 'timesheet' then exists (select 1 from timesheets where id = entity_uuid and employee_id = auth_employee_row_id())
    when 'expense_claim' then exists (select 1 from expense_claims where id = entity_uuid and employee_id = auth_employee_row_id())
    else false
  end;
$$;

-- Start from a clean slate on these tables.
do $$
declare
  t text;
  pol record;
begin
  foreach t in array array['attendance', 'leave_requests', 'leave_balances', 'timesheets', 'timesheet_entries', 'expense_claims', 'expense_line_items', 'approval_steps', 'employee_documents', 'dcr_leads', 'dcr_interactions'] loop
    for pol in select policyname from pg_policies where schemaname = 'public' and tablename = t loop
      execute format('drop policy %I on %I', pol.policyname, t);
    end loop;
    execute format('create policy %1$s_platform_admin on %1$I for all using (auth_role() = ''superadmin'') with check (auth_role() = ''superadmin'')', t);
  end loop;
end $$;

-- Attendance.
create policy attendance_read on attendance for select using (auth_can_see_employee(employee_id));
create policy attendance_payroll_read on attendance for select
  using (company_id = auth_company_id() and (select auth_processes_payroll()));
create policy attendance_insert_own on attendance for insert
  with check (company_id = auth_company_id() and employee_id = (select auth_employee_row_id()));
create policy attendance_update_own on attendance for update
  using (company_id = auth_company_id() and employee_id = (select auth_employee_row_id()))
  with check (company_id = auth_company_id() and employee_id = (select auth_employee_row_id()));

-- Leave.
create policy leave_requests_read on leave_requests for select using (auth_can_see_employee(employee_id));
create policy leave_requests_payroll_read on leave_requests for select
  using (company_id = auth_company_id() and (select auth_processes_payroll()));
create policy leave_requests_submit_own on leave_requests for insert
  with check (
    company_id = auth_company_id()
    and employee_id = (select auth_employee_row_id())
    and (status = 'submitted' or (status = 'approved' and (select auth_hierarchy_role()) = 'ceo'))
  );
create policy leave_balances_read on leave_balances for select using (auth_can_see_employee(employee_id));

-- Timesheets.
create policy timesheets_read on timesheets for select using (auth_can_see_employee(employee_id));
create policy timesheets_insert_own on timesheets for insert
  with check (company_id = auth_company_id() and employee_id = (select auth_employee_row_id()) and status in ('draft', 'submitted'));
create policy timesheets_update_own on timesheets for update
  using (company_id = auth_company_id() and employee_id = (select auth_employee_row_id()) and status in ('draft', 'rejected'))
  with check (company_id = auth_company_id() and employee_id = (select auth_employee_row_id()) and status in ('draft', 'submitted'));
create policy timesheet_entries_read on timesheet_entries for select
  using (exists (select 1 from timesheets t where t.id = timesheet_id));
create policy timesheet_entries_write_own on timesheet_entries for all
  using (company_id = auth_company_id() and exists (select 1 from timesheets t where t.id = timesheet_id and t.employee_id = (select auth_employee_row_id()) and t.status = 'draft'))
  with check (company_id = auth_company_id() and exists (select 1 from timesheets t where t.id = timesheet_id and t.employee_id = (select auth_employee_row_id()) and t.status = 'draft'));

-- Expense claims.
create policy expense_claims_read on expense_claims for select
  using (auth_can_see_employee(employee_id) or (company_id = auth_company_id() and (select auth_processes_claims())));
create policy expense_claims_insert_own on expense_claims for insert
  with check (
    company_id = auth_company_id()
    and employee_id = (select auth_employee_row_id())
    and (status in ('draft', 'submitted') or (status = 'ready_for_payment' and (select auth_hierarchy_role()) = 'ceo'))
  );
create policy expense_claims_update_own on expense_claims for update
  using (company_id = auth_company_id() and employee_id = (select auth_employee_row_id()) and status in ('draft', 'rejected'))
  with check (
    company_id = auth_company_id()
    and employee_id = (select auth_employee_row_id())
    and (status in ('draft', 'submitted') or (status = 'ready_for_payment' and (select auth_hierarchy_role()) = 'ceo'))
  );
create policy expense_claims_delete_own on expense_claims for delete
  using (company_id = auth_company_id() and employee_id = (select auth_employee_row_id()) and status <> 'paid');
create policy expense_claims_processors on expense_claims for all
  using (company_id = auth_company_id() and (select auth_processes_claims()))
  with check (company_id = auth_company_id() and (select auth_processes_claims()));
create policy expense_line_items_read on expense_line_items for select
  using (exists (select 1 from expense_claims c where c.id = claim_id));
create policy expense_line_items_processors on expense_line_items for all
  using (company_id = auth_company_id() and (select auth_processes_claims()))
  with check (company_id = auth_company_id() and (select auth_processes_claims()));

-- Approval steps.
create policy approval_steps_read on approval_steps for select
  using (
    company_id = auth_company_id()
    and (
      auth_role() = 'company_admin'
      or approver_employee_id = (select auth_employee_row_id())
      or approver_user_id = auth.uid()
      or (entity_type::text = 'expense_claim' and (select auth_processes_claims()))
      or approval_entity_owner_is_me(entity_type::text, entity_id)
    )
  );
create policy approval_steps_create_for_own_request on approval_steps for insert
  with check (company_id = auth_company_id() and status = 'pending' and approval_entity_owner_is_me(entity_type::text, entity_id));
create policy approval_steps_processors on approval_steps for all
  using (company_id = auth_company_id() and entity_type::text = 'expense_claim' and (select auth_processes_claims()))
  with check (company_id = auth_company_id() and entity_type::text = 'expense_claim' and (select auth_processes_claims()));

-- Employee documents: the employee and the company admin only.
create policy employee_documents_access on employee_documents for all
  using (company_id = auth_company_id() and (auth_role() = 'company_admin' or employee_id = (select auth_employee_row_id())))
  with check (company_id = auth_company_id() and (auth_role() = 'company_admin' or employee_id = (select auth_employee_row_id())));

-- Leads and call interactions.
create policy dcr_leads_read on dcr_leads for select
  using (auth_can_see_employee(employee_id) or (company_id = auth_company_id() and (select auth_has_toggle('view_all_leads'))));
create policy dcr_leads_write_own on dcr_leads for all
  using (company_id = auth_company_id() and employee_id = (select auth_employee_row_id()))
  with check (company_id = auth_company_id() and employee_id = (select auth_employee_row_id()));
create policy dcr_interactions_read on dcr_interactions for select
  using (auth_can_see_employee(employee_id) or (company_id = auth_company_id() and (select auth_has_toggle('view_all_leads'))));
create policy dcr_interactions_write_own on dcr_interactions for all
  using (company_id = auth_company_id() and employee_id = (select auth_employee_row_id()))
  with check (company_id = auth_company_id() and employee_id = (select auth_employee_row_id()));

commit;

-- VERIFY (read-only): every table above should show its *_platform_admin policy
-- plus the policies named in this file:
--   select tablename, policyname, cmd from pg_policies
--   where schemaname = 'public' and tablename in ('attendance','leave_requests','leave_balances','timesheets','timesheet_entries','expense_claims','expense_line_items','approval_steps','employee_documents','dcr_leads','dcr_interactions')
--   order by tablename, policyname;
--
-- ROLLBACK: supabase/rollbacks/20261122_rollback_employee_data_access.sql
