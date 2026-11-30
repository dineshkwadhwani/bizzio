-- Plan modules (Phase 2). Subscription plans now sell the twelve-module model:
--   Basic    : HRMS, Time Reporting, Expense, Sales
--   Advanced : Basic + Operations + Payroll
--   Pro      : Advanced + Finance + Travel Expenses (reserved, not built yet) + custom email domain
--   ProMax   : everything, including features added later
-- Insights, Notifications, Platform and Support are included in every plan and
-- are not stored in the bundle.
--
-- >>> RUN ORDER: deploy the application code FIRST, then run this file. <<<
-- The new code reads the new keys and still understands the old ones, so the
-- deploy is safe before this runs. Running this first would hide features from
-- the old code.
--
-- Effects (as reviewed against live data):
--   * The 2 active Basic companies gain Time Reporting, Expense and Sales.
--   * The 2 ProMax companies keep everything.
--   * Permission templates get two new switches, access_expense and access_payroll,
--     so Expense claim processing and Payroll no longer require Finance access.
--     Templates that processed claims or salary through Finance keep doing so.

begin;

-- 1. Replace each plan's bundle with the new keys only (no legacy keys).
update subscription_plans set feature_bundle =
  '{"hrms": true, "time_reporting": true, "expense": true, "sales": true, "operations": false, "payroll": false, "finance": false, "travel_expenses": false, "custom_email_domain": false}'::jsonb
where lower(name) = 'basic';

update subscription_plans set feature_bundle =
  '{"hrms": true, "time_reporting": true, "expense": true, "sales": true, "operations": true, "payroll": true, "finance": false, "travel_expenses": false, "custom_email_domain": false}'::jsonb
where lower(name) = 'advanced';

update subscription_plans set feature_bundle =
  '{"hrms": true, "time_reporting": true, "expense": true, "sales": true, "operations": true, "payroll": true, "finance": true, "travel_expenses": true, "custom_email_domain": true}'::jsonb
where lower(name) = 'pro';

update subscription_plans set feature_bundle =
  '{"hrms": true, "time_reporting": true, "expense": true, "sales": true, "operations": true, "payroll": true, "finance": true, "travel_expenses": true, "custom_email_domain": true}'::jsonb
where lower(name) in ('promax', 'pro max', 'max pro', 'maxpro');

-- Pro is currently inactive; it becomes a sellable plan (Advanced plus Finance
-- and Travel Expenses, which is not built yet).
update subscription_plans set is_active = true where lower(name) = 'pro';

-- 2. Backfill the two new template switches from what each template already grants.
update permission_templates
set toggles = toggles || jsonb_build_object(
  'access_expense',
    coalesce((toggles ->> 'access_finance')::boolean, false)
    and (coalesce((toggles ->> 'pay_expenses')::boolean, false)
      or coalesce((toggles ->> 'finance_expense_claims')::boolean, false)
      or coalesce((toggles ->> 'approve_expenses')::boolean, false)),
  'access_payroll',
    coalesce((toggles ->> 'access_finance')::boolean, false)
    and coalesce((toggles ->> 'finance_salary')::boolean, false)
);

commit;

-- VERIFY (read-only), should list every plan with the new keys:
--   select name, is_active, feature_bundle from subscription_plans order by name;
-- and every template with both new switches present:
--   select name, toggles ->> 'access_expense' as expense, toggles ->> 'access_payroll' as payroll
--   from permission_templates order by name;
