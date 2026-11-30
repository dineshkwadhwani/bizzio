-- Restrict who can WRITE company configuration straight through the database.
--
-- Until now every table below had one policy: "any signed-in user of the company
-- may do anything". The admin screens hide the pages, but anyone with a login
-- could call the database directly and, for example, edit a permission
-- template, give themselves Finance access, or change their company's plan.
--
-- After this migration:
--   * Everyone in a company can still READ these tables (the app needs that).
--   * Only the company admin (and the platform admin) can WRITE departments,
--     titles, leave types, holidays, permission templates, account heads and
--     projects.
--   * Employees: only a company admin can add or remove employees. An employee
--     can change only their own phone, emergency contact and photo; every other
--     column (role, access, template, salary, bank, status ...) is refused.
--   * Companies: only a company admin can update their company, and only its
--     branding, approval depth and email settings. Plan, status and billing
--     fields can be changed only by the platform admin or the server.
--
-- Server code that uses the service role is unaffected (it bypasses these rules).
-- Additive and re-runnable. Reads on sensitive tables (salary, ledger ...) are
-- NOT tightened here; that is a separate step.
--
-- >>> Read the VERIFY queries at the bottom after running. <<<

begin;

create or replace function is_company_admin_of(target_company uuid)
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select coalesce(auth_role() = 'company_admin' and target_company = auth_company_id(), false);
$$;

-- 0. Triggers that create account heads, departments or template links on behalf
-- of whoever saved a vendor, customer, employee or company must keep working
-- for people who cannot write those tables themselves (an Operations user adding
-- a vendor creates its account head). They write only from the row just saved,
-- so they run with the function owner's rights.
do $$
declare
  fn text;
begin
  foreach fn in array array[
    'create_vendor_party_account', 'sync_vendor_party_account',
    'create_customer_party_account', 'sync_customer_party_account',
    'create_employee_salary_account', 'sync_employee_salary_account',
    'seed_rounding_off_account', 'seed_company_defaults',
    'sync_title_employees_permission_template', 'sync_employee_permission_template_from_title'
  ] loop
    if to_regprocedure(fn || '()') is not null then
      execute format('alter function %I() security definer set search_path = public', fn);
    end if;
  end loop;
end $$;

-- 1. Configuration tables: anyone in the company reads, only admins write.
do $$
declare
  t text;
begin
  foreach t in array array['departments', 'titles', 'leave_types', 'holidays', 'permission_templates', 'account_heads', 'projects'] loop
    execute format('drop policy if exists tenant_isolation_%1$s on %1$I', t);
    execute format('drop policy if exists %1$s_tenant_isolation on %1$I', t);
    execute format('drop policy if exists %1$s_select_tenant on %1$I', t);
    execute format('drop policy if exists %1$s_write_admin on %1$I', t);
    execute format($p$
      create policy %1$s_select_tenant on %1$I for select
      using (auth_role() = 'superadmin' or company_id = auth_company_id())
    $p$, t);
    execute format($p$
      create policy %1$s_write_admin on %1$I for all
      using (auth_role() = 'superadmin' or is_company_admin_of(company_id))
      with check (auth_role() = 'superadmin' or is_company_admin_of(company_id))
    $p$, t);
  end loop;
end $$;

-- 2. Employees.
drop policy if exists tenant_isolation_employees on employees;
drop policy if exists employees_select_tenant on employees;
drop policy if exists employees_insert_admin on employees;
drop policy if exists employees_delete_admin on employees;
drop policy if exists employees_update_admin_or_self on employees;

create policy employees_select_tenant on employees for select
  using (auth_role() = 'superadmin' or company_id = auth_company_id());
create policy employees_insert_admin on employees for insert
  with check (auth_role() = 'superadmin' or is_company_admin_of(company_id));
create policy employees_delete_admin on employees for delete
  using (auth_role() = 'superadmin' or is_company_admin_of(company_id));
create policy employees_update_admin_or_self on employees for update
  using (auth_role() = 'superadmin' or is_company_admin_of(company_id) or (company_id = auth_company_id() and user_id = auth.uid()))
  with check (auth_role() = 'superadmin' or is_company_admin_of(company_id) or (company_id = auth_company_id() and user_id = auth.uid()));

-- A policy cannot limit columns, so a trigger does. It runs first (the name sorts
-- before the other employee triggers). Calls without a signed-in user (the
-- server using the service role, the SQL editor) are not restricted.
create or replace function employees_self_service_guard()
returns trigger
language plpgsql
as $$
declare
  self_service text[] := array['phone', 'emergency_contact_name', 'emergency_contact_phone', 'profile_photo_url', 'updated_at'];
begin
  if auth.uid() is null or auth_role() in ('superadmin', 'company_admin') then
    return new;
  end if;
  if (to_jsonb(new) - self_service) is distinct from (to_jsonb(old) - self_service) then
    raise exception 'You can only change your own phone, emergency contact and photo.' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists a_employees_self_service_guard on employees;
create trigger a_employees_self_service_guard
  before update on employees
  for each row execute function employees_self_service_guard();

-- 3. Companies: admins edit branding, approval depth and email settings only.
drop policy if exists companies_update on companies;
drop policy if exists companies_update_admin on companies;
create policy companies_update_admin on companies for update
  using (auth_role() = 'superadmin' or is_company_admin_of(id))
  with check (auth_role() = 'superadmin' or is_company_admin_of(id));

create or replace function companies_admin_column_guard()
returns trigger
language plpgsql
as $$
declare
  admin_editable text[] := array[
    'logo_url', 'branding_color', 'branding_font_color', 'approval_hierarchy_depth',
    'resend_enabled', 'resend_api_key_encrypted', 'resend_from_name', 'resend_from_email',
    'resend_reply_to', 'resend_domain_verified', 'resend_configured_at'
  ];
begin
  if auth.uid() is null or auth_role() = 'superadmin' then
    return new;
  end if;
  if (to_jsonb(new) - admin_editable) is distinct from (to_jsonb(old) - admin_editable) then
    raise exception 'Only the platform admin can change this company setting.' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists a_companies_admin_column_guard on companies;
create trigger a_companies_admin_column_guard
  before update on companies
  for each row execute function companies_admin_column_guard();

commit;

-- VERIFY (read-only). Expect, for each table, one *_select_tenant policy and one
-- *_write_admin policy; employees has four; companies keeps companies_select,
-- companies_insert_public and companies_update_admin:
--   select tablename, policyname, cmd from pg_policies
--   where schemaname = 'public'
--     and tablename in ('departments','titles','leave_types','holidays','permission_templates','account_heads','projects','employees','companies')
--   order by tablename, policyname;
