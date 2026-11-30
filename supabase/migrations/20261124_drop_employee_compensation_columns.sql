-- Salary and bank details move off the employee record (step 4, part 2 of 2).
--
-- >>> DO NOT RUN until 20261123_employee_compensation.sql has been run, the
-- >>> matching code is deployed, and you have checked payroll, the Salary screen,
-- >>> Add Employee and Edit Employee. <<<
--
-- Before dropping, it copies again any employee whose details were saved to the
-- old columns after part 1 (for example, someone added before the deploy), then
-- removes the columns from employees, so colleagues can no longer read them.
-- The data is kept in employee_compensation, and a backup copy of the old columns
-- is saved in employee_compensation_backup_20261124 (service role only).

begin;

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

-- Keep a copy of the old columns, readable only by the service role, in case it is
-- ever needed. Drop it yourself once you are satisfied:  drop table employee_compensation_backup_20261124;
create table if not exists employee_compensation_backup_20261124 as
select id as employee_id, company_id, payable_salary, bank_account_no, bank_ifsc, bank_name,
       salary_basic, salary_hra, salary_bonus, salary_special_allowance, salary_other_allowance,
       salary_tax_deduction, salary_professional_tax, salary_other_deductions, salary_tds
from employees;
alter table employee_compensation_backup_20261124 enable row level security;

alter table employees
  drop column if exists payable_salary,
  drop column if exists bank_account_no,
  drop column if exists bank_ifsc,
  drop column if exists bank_name,
  drop column if exists salary_basic,
  drop column if exists salary_hra,
  drop column if exists salary_bonus,
  drop column if exists salary_special_allowance,
  drop column if exists salary_other_allowance,
  drop column if exists salary_tax_deduction,
  drop column if exists salary_professional_tax,
  drop column if exists salary_other_deductions,
  drop column if exists salary_tds;

commit;
