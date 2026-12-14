-- Fix "column reference "amount" is ambiguous" when an advance is applied to an
-- issued invoice (receipt posting, or saving a non-draft invoice with an advance).
--
-- replace_customer_advance_application_atomic declared PL/pgSQL variables named
-- amount, journal_id and event_id, which clash with column names of the tables it
-- updates and queries. 20261016 qualified one DELETE only. This version renames
-- the variables (v_ prefix) and is otherwise identical to 20261011, including the
-- same signature, permissions and behaviour.
--
-- >>> RUN ORDER: any time; it is independent of the code deploy. Re-runnable. <<<

create or replace function public.replace_customer_advance_application_atomic(
  p_company_id uuid,
  p_actor_employee_id uuid,
  p_invoice_id uuid,
  p_customer_id uuid,
  p_advance_id uuid,
  p_amount numeric,
  p_invoice_total numeric,
  p_invoice_status text,
  p_invoice_date date,
  p_invoice_number text
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  actor record;
  old_app record;
  old_advance record;
  advance record;
  customer record;
  application_id uuid;
  v_journal_id uuid;
  v_event_id uuid;
  old_event_id uuid;
  v_amount numeric(14,2) := round(p_amount, 2);
  available numeric(14,2);
begin
  select e.id, e.company_id, e.user_id, e.status, e.left_at into actor from employees e where e.id = p_actor_employee_id and e.company_id = p_company_id and e.user_id = auth.uid() for update;
  if actor.id is null or actor.status <> 'active' or actor.left_at is not null then raise exception 'The advance edit actor is not active in this company'; end if;
  select * into old_app from customer_advance_applications caa where caa.company_id = p_company_id and caa.invoice_id = p_invoice_id order by caa.created_at limit 1 for update;
  if old_app.id is not null and old_app.advance_id = p_advance_id and abs(old_app.amount - v_amount) <= 0.005 and (p_invoice_status = 'draft' or old_app.journal_id is not null) then
    return jsonb_build_object('ok', true, 'application_id', old_app.id, 'unchanged', true);
  end if;
  if exists (select 1 from receipts r where r.company_id = p_company_id and r.invoice_id = p_invoice_id) then raise exception 'The advance application cannot be changed after a receipt has been posted'; end if;
  if old_app.id is not null then
    select * into old_advance from customer_advances ca where ca.id = old_app.advance_id and ca.company_id = p_company_id for update;
    if old_app.journal_id is not null then
      select le.transaction_event_id into old_event_id from ledger_entries le where le.company_id = p_company_id and le.journal_id = old_app.journal_id limit 1;
      delete from ledger_entries as le where le.company_id = p_company_id and le.journal_id = old_app.journal_id;
      if old_event_id is not null then delete from transaction_events te where te.company_id = p_company_id and te.id = old_event_id; end if;
    end if;
    delete from customer_advance_applications caa where caa.id = old_app.id and caa.company_id = p_company_id;
    if old_app.journal_id is not null then update customer_advances ca set applied_amount = round(greatest(0, coalesce(ca.applied_amount, 0) - old_app.amount), 2) where ca.id = old_advance.id and ca.company_id = p_company_id; end if;
  end if;
  if v_amount <= 0 then return jsonb_build_object('ok', true, 'removed', true); end if;
  select * into advance from customer_advances ca where ca.id = p_advance_id and ca.company_id = p_company_id and ca.customer_id = p_customer_id for update;
  if not found then raise exception 'The selected customer advance was not found'; end if;
  select * into customer from customers c where c.id = p_customer_id and c.company_id = p_company_id for update;
  if customer.party_account_head_id is null or advance.account_head_id is null then raise exception 'Customer advance accounts are missing'; end if;
  available := advance.amount - coalesce(advance.applied_amount, 0);
  if v_amount > available + 0.005 or v_amount > p_invoice_total + 0.005 then raise exception 'The advance application exceeds the available amount'; end if;
  application_id := coalesce(old_app.id, gen_random_uuid());
  if p_invoice_status = 'draft' then
    insert into customer_advance_applications (id, company_id, advance_id, invoice_id, amount, journal_id, created_by) values (application_id, p_company_id, advance.id, p_invoice_id, v_amount, null, p_actor_employee_id);
  else
    v_journal_id := gen_random_uuid(); v_event_id := gen_random_uuid();
    insert into transaction_events (id, company_id, event_type, source_type, source_id, event_date, description, primary_journal_id, created_by) values (v_event_id, p_company_id, 'customer_advance_application', 'customer_advance_application', application_id, p_invoice_date, 'Advance applied to invoice ' || p_invoice_number, v_journal_id, p_actor_employee_id);
    insert into ledger_entries (company_id, account_head_id, entry_type, amount, is_accountable, source_type, source_id, description, journal_id, journal_line, transaction_event_id, entry_date, created_by) values
      (p_company_id, advance.account_head_id, 'debit', v_amount, true, 'customer_advance_application', application_id, 'Advance applied to invoice ' || p_invoice_number, v_journal_id, 'Customer Advance Applied', v_event_id, p_invoice_date, p_actor_employee_id),
      (p_company_id, customer.party_account_head_id, 'credit', v_amount, true, 'customer_advance_application', application_id, 'Advance applied to invoice ' || p_invoice_number, v_journal_id, 'Customer Receivable', v_event_id, p_invoice_date, p_actor_employee_id);
    insert into customer_advance_applications (id, company_id, advance_id, invoice_id, amount, journal_id, created_by) values (application_id, p_company_id, advance.id, p_invoice_id, v_amount, v_journal_id, p_actor_employee_id);
    update customer_advances ca set applied_amount = round(coalesce(ca.applied_amount, 0) + v_amount, 2) where ca.id = advance.id and ca.company_id = p_company_id;
  end if;
  return jsonb_build_object('ok', true, 'application_id', application_id, 'journal_id', v_journal_id, 'transaction_event_id', v_event_id);
end;
$$;

revoke all on function public.replace_customer_advance_application_atomic(uuid, uuid, uuid, uuid, uuid, numeric, numeric, text, date, text) from public;
grant execute on function public.replace_customer_advance_application_atomic(uuid, uuid, uuid, uuid, uuid, numeric, numeric, text, date, text) to authenticated;
