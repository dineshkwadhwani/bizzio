-- Template module access: a Permission Template decides which modules everyone
-- with that title can use. The per-employee capability checkboxes are replaced
-- by four switches stored in the template (access_finance, access_operations,
-- access_sales, access_time_reporting). The employees.is_* columns stay, kept in
-- sync by triggers, because SQL functions and the app guards read them.
--
-- >>> DO NOT RUN until you have approved the impact list. <<<
-- To see exactly who would change, run the PREVIEW query below on its own first.
-- With the data as reviewed it should return 5 rows:
--   CON-0018 loses Finance, CON-0020 loses Operations, EMP-0004 loses
--   Timesheets, EMP-0010 gains Operations and Sales.
--
-- PREVIEW (read-only):
--   with stats as (
--     select e.permission_template_id as tid, count(*) as n,
--            count(*) filter (where e.is_finance) as fin,
--            count(*) filter (where e.is_operations) as ops,
--            count(*) filter (where e.is_sales) as sal,
--            count(*) filter (where e.is_software_engineer) as tim
--     from employees e where e.status = 'active' and e.permission_template_id is not null
--     group by 1
--   )
--   select e.employee_code, e.name,
--          e.is_finance as finance_now,    (s.fin * 2 >= s.n) as finance_after,
--          e.is_operations as ops_now,     (s.ops * 2 >= s.n) as ops_after,
--          e.is_sales as sales_now,        (s.sal * 2 >= s.n) as sales_after,
--          e.is_software_engineer as time_now, (s.tim * 2 >= s.n) as time_after
--   from employees e join stats s on s.tid = e.permission_template_id
--   where e.status = 'active'
--     and (e.is_finance <> (s.fin * 2 >= s.n) or e.is_operations <> (s.ops * 2 >= s.n)
--       or e.is_sales <> (s.sal * 2 >= s.n) or e.is_software_engineer <> (s.tim * 2 >= s.n))
--   order by e.employee_code;
--
-- Rule: for a template with active members, a module switch is ON when at least
-- half of them currently have it. A template with no members takes its switches
-- from the permissions it already grants. Stray permissions inside a module whose
-- switch is off have no effect. Support and HR flags are not part of templates
-- (Support is open to everyone; the HR flag never controlled anything).

begin;

create or replace function template_grants_any(toggles jsonb, keys text[])
returns boolean
language sql
immutable
as $$
  select exists (select 1 from unnest(keys) as k where coalesce((toggles ->> k)::boolean, false));
$$;

-- 1. Backfill each template's module switches.
with stats as (
  select e.permission_template_id as template_id,
         count(*) as members,
         count(*) filter (where e.is_finance) as finance,
         count(*) filter (where e.is_operations) as operations,
         count(*) filter (where e.is_sales) as sales,
         count(*) filter (where e.is_software_engineer) as time_reporting
  from employees e
  where e.status = 'active' and e.permission_template_id is not null
  group by e.permission_template_id
)
update permission_templates pt
set toggles = pt.toggles || jsonb_build_object(
  'access_finance', case when s.members is null
    then template_grants_any(pt.toggles, array['finance_make_payments', 'finance_receive_payments', 'finance_salary', 'finance_adhoc_entries', 'finance_bank_import', 'finance_expense_claims', 'edit_transactions', 'pay_expenses', 'view_finance_journal_report', 'view_finance_transaction_report', 'view_finance_balance_sheet'])
    else s.finance * 2 >= s.members end,
  'access_operations', case when s.members is null
    then template_grants_any(pt.toggles, array['operations_vendors', 'operations_customers', 'operations_purchase_orders', 'operations_purchase_invoices', 'operations_sales_orders', 'operations_sales_invoices', 'edit_invoices'])
    else s.operations * 2 >= s.members end,
  'access_sales', case when s.members is null
    then template_grants_any(pt.toggles, array['manage_leads', 'view_all_leads', 'sales_quotations', 'submit_dcr'])
    else s.sales * 2 >= s.members end,
  'access_time_reporting', case when s.members is null
    then template_grants_any(pt.toggles, array['submit_timesheet'])
    else s.time_reporting * 2 >= s.members end
)
from permission_templates source
left join stats s on s.template_id = source.id
where pt.id = source.id;

-- 2. Keep employees.is_* in line with their template from now on.
create or replace function sync_employee_capabilities_from_template()
returns trigger
language plpgsql
as $$
declare
  template_toggles jsonb;
begin
  select toggles into template_toggles from permission_templates where id = new.permission_template_id;
  new.is_finance := coalesce((template_toggles ->> 'access_finance')::boolean, false);
  new.is_operations := coalesce((template_toggles ->> 'access_operations')::boolean, false);
  new.is_sales := coalesce((template_toggles ->> 'access_sales')::boolean, false);
  new.is_software_engineer := coalesce((template_toggles ->> 'access_time_reporting')::boolean, false);
  if new.is_finance and new.finance_scope is null then
    new.finance_scope := 'department';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_employees_sync_capabilities on employees;
create trigger trg_employees_sync_capabilities
  before insert or update of permission_template_id on employees
  for each row execute function sync_employee_capabilities_from_template();

create or replace function sync_employees_after_template_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.toggles is distinct from old.toggles then
    update employees e
    set is_finance = coalesce((new.toggles ->> 'access_finance')::boolean, false),
        is_operations = coalesce((new.toggles ->> 'access_operations')::boolean, false),
        is_sales = coalesce((new.toggles ->> 'access_sales')::boolean, false),
        is_software_engineer = coalesce((new.toggles ->> 'access_time_reporting')::boolean, false),
        finance_scope = case
          when coalesce((new.toggles ->> 'access_finance')::boolean, false) and e.finance_scope is null then 'department'
          else e.finance_scope
        end
    where e.permission_template_id = new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_permission_templates_sync_employees on permission_templates;
create trigger trg_permission_templates_sync_employees
  after update of toggles on permission_templates
  for each row execute function sync_employees_after_template_change();

-- 3. Apply the template switches to the employees that already exist.
-- Employees without a template are left exactly as they are.
update employees e
set is_finance = coalesce((pt.toggles ->> 'access_finance')::boolean, false),
    is_operations = coalesce((pt.toggles ->> 'access_operations')::boolean, false),
    is_sales = coalesce((pt.toggles ->> 'access_sales')::boolean, false),
    is_software_engineer = coalesce((pt.toggles ->> 'access_time_reporting')::boolean, false),
    finance_scope = case
      when coalesce((pt.toggles ->> 'access_finance')::boolean, false) and e.finance_scope is null then 'department'
      else e.finance_scope
    end
from permission_templates pt
where pt.id = e.permission_template_id;

drop function template_grants_any(jsonb, text[]);

commit;
