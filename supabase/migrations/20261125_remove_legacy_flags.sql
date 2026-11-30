-- Remove flags that no longer do anything.
--
--  * employees.is_hr, employees.is_support, employees.hr_screens: HR never
--    controlled anything, Support is open to everyone, and hr_screens was never
--    built. They were only displayed as badges. The application no longer reads
--    them.
--  * The "finance_reports" company feature override: nothing in the app sets it
--    (every row is "on") and the application no longer reads it. Finance reports
--    are controlled by the Finance module and the report permissions.
--
-- >>> RUN ORDER: deploy the matching code FIRST. The old code selects these
-- >>> columns and would fail once they are gone. <<<
--
-- A small copy of the dropped employee flags is kept in
-- employee_legacy_flags_backup_20261125 (service role only), mainly to remember
-- which employees were flagged HR. Drop it when you no longer need it:
--   drop table employee_legacy_flags_backup_20261125;
-- One-shot: do not re-run after the columns are gone.

begin;

create table if not exists employee_legacy_flags_backup_20261125 as
select id as employee_id, company_id, is_hr, is_support, hr_screens
from employees
where is_hr or is_support or coalesce(hr_screens, '[]'::jsonb) not in ('[]'::jsonb, 'null'::jsonb);
alter table employee_legacy_flags_backup_20261125 enable row level security;

alter table employees
  drop column if exists is_hr,
  drop column if exists is_support,
  drop column if exists hr_screens;

delete from company_feature_overrides where feature_key = 'finance_reports';

commit;

-- VERIFY (read-only):
--   select count(*) from employee_legacy_flags_backup_20261125;   -- the flagged employees, if any
--   select column_name from information_schema.columns where table_name = 'employees' and column_name in ('is_hr','is_support','hr_screens');  -- expect no rows
