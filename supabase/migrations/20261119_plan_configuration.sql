-- Plan configuration. The platform admin manages plans from /superadmin/plans:
-- name, description, prices, which modules and which individual features each
-- plan includes, and whether it is on sale. This adds the columns that screen
-- needs and a change history.
--
-- Additive only. Run it BEFORE using the new plans page (it is safe to run
-- before or after the matching deploy).
--
-- Feature-level choices live in subscription_plans.feature_bundle as
-- "excluded_features": a list of permission keys switched off for that plan
-- inside modules it includes. A bundle without the key excludes nothing, so
-- existing plans are unchanged.

begin;

alter table subscription_plans add column if not exists description text;
alter table subscription_plans add column if not exists sort_order integer not null default 100;
alter table subscription_plans add column if not exists updated_at timestamptz not null default now();

update subscription_plans set sort_order = 1, description = coalesce(description, 'HR, timesheets, expense claims and sales tracking for a small team.') where lower(name) = 'basic';
update subscription_plans set sort_order = 2, description = coalesce(description, 'Adds payroll and your sales and purchase operations.') where lower(name) = 'advanced';
update subscription_plans set sort_order = 3, description = coalesce(description, 'Everything in Advanced, plus finance and accounting, and Travel Expenses as it launches.') where lower(name) = 'pro';
update subscription_plans set sort_order = 4, description = coalesce(description, 'Complete business-wide control, with every feature we add.') where lower(name) in ('promax', 'pro max', 'max pro', 'maxpro');

create table if not exists plan_change_log (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid references subscription_plans(id) on delete set null,
  plan_name text not null,
  action text not null check (action in ('created', 'updated')),
  summary text not null,
  details jsonb not null default '{}'::jsonb,
  affected_companies integer not null default 0,
  changed_by uuid,
  changed_by_name text,
  created_at timestamptz not null default now()
);

create index if not exists plan_change_log_created_idx on plan_change_log (created_at desc);

-- No policies: only the service role (the platform admin APIs) can read or write.
alter table plan_change_log enable row level security;

commit;

-- VERIFY (read-only):
--   select name, sort_order, left(description, 40) as description from subscription_plans order by sort_order;
--   select count(*) from plan_change_log;
