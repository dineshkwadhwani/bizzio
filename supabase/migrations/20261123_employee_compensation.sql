-- Salary and bank details move off the employee record (step 4 of the database
-- access hardening, part 1 of 2).
--
-- Every colleague can read every row of "employees" through the database, which
-- included payable salary, the salary breakdown and bank account details. They
-- now live in employee_compensation, readable only by:
--   * the employee themselves,
--   * people who run payroll (Finance, or the Payroll switch),
--   * the company admin and the platform admin.
-- Only the company admin and the platform admin can write them (the server writes
-- them when an employee is added or edited).
--
-- This file only CREATES the table and copies the data; the old columns stay on
-- employees until part 2 (20261124_drop_employee_compensation_columns.sql), so
-- the running app keeps working.
--
-- RUN ORDER
--   1. Run this file.
--   2. Deploy the matching code (it reads and writes employee_compensation).
--   3. Check payroll, the Salary screen, Add Employee and Edit Employee.
--   4. Run 20261124_drop_employee_compensation_columns.sql, which removes the
--      salary and bank columns from employees. Until then they are still readable.
-- Re-runnable.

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

create table if not exists employee_compensation (
  employee_id              uuid primary key references employees(id) on delete cascade,
  company_id               uuid not null references companies(id) on delete cascade,
  payable_salary           numeric(14,2),
  bank_account_no          text,
  bank_ifsc                text,
  bank_name                text,
  salary_basic             numeric(14,2) not null default 0,
  salary_hra               numeric(14,2) not null default 0,
  salary_bonus             numeric(14,2) not null default 0,
  salary_special_allowance numeric(14,2) not null default 0,
  salary_other_allowance   numeric(14,2) not null default 0,
  salary_tax_deduction     numeric(14,2) not null default 0,
  salary_professional_tax  numeric(14,2) not null default 0,
  salary_other_deductions  numeric(14,2) not null default 0,
  salary_tds               numeric(14,2) not null default 0,
  updated_at               timestamptz not null default now()
);

create index if not exists idx_employee_compensation_company on employee_compensation(company_id);

alter table employee_compensation enable row level security;

drop policy if exists employee_compensation_read on employee_compensation;
drop policy if exists employee_compensation_write on employee_compensation;
create policy employee_compensation_read on employee_compensation for select
  using (
    auth_role() = 'superadmin'
    or (
      company_id = auth_company_id()
      and (
        auth_role() = 'company_admin'
        or employee_id = (select auth_employee_row_id())
        or (select auth_processes_payroll())
      )
    )
  );
create policy employee_compensation_write on employee_compensation for all
  using (auth_role() = 'superadmin' or (company_id = auth_company_id() and auth_role() = 'company_admin'))
  with check (auth_role() = 'superadmin' or (company_id = auth_company_id() and auth_role() = 'company_admin'));

-- Copy what exists today. Re-running refreshes rows that are still empty, so
-- nothing is lost if employees were added between this file and the deploy.
insert into employee_compensation (
  employee_id, company_id, payable_salary, bank_account_no, bank_ifsc, bank_name,
  salary_basic, salary_hra, salary_bonus, salary_special_allowance, salary_other_allowance,
  salary_tax_deduction, salary_professional_tax, salary_other_deductions, salary_tds
)
select
  e.id, e.company_id, e.payable_salary, e.bank_account_no, e.bank_ifsc, e.bank_name,
  coalesce(e.salary_basic, 0), coalesce(e.salary_hra, 0), coalesce(e.salary_bonus, 0),
  coalesce(e.salary_special_allowance, 0), coalesce(e.salary_other_allowance, 0),
  coalesce(e.salary_tax_deduction, 0), coalesce(e.salary_professional_tax, 0),
  coalesce(e.salary_other_deductions, 0), coalesce(e.salary_tds, 0)
from employees e
on conflict (employee_id) do nothing;

commit;

-- VERIFY (read-only): both numbers should match.
--   select (select count(*) from employees) as employees, (select count(*) from employee_compensation) as compensation_rows;
--   select count(*) as mismatched from employees e join employee_compensation c on c.employee_id = e.id
--   where e.payable_salary is distinct from c.payable_salary or e.bank_account_no is distinct from c.bank_account_no;  -- expect 0
