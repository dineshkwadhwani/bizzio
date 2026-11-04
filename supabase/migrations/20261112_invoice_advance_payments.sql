-- Record a customer advance directly against a saved draft sales invoice.
-- The receipt and its pending invoice application are committed together.

alter table customer_advances
  add column if not exists payment_comment text;

create or replace function record_invoice_advance_payment_atomic(
  p_company_id uuid,
  p_actor_employee_id uuid,
  p_invoice_id uuid,
  p_payment_mode payment_mode,
  p_amount numeric,
  p_received_at date,
  p_reference_number text default null,
  p_payment_comment text default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  actor record;
  invoice record;
  customer record;
  payment_account_id uuid;
  advance_account_id uuid;
  advance_id uuid := gen_random_uuid();
  application_id uuid := gen_random_uuid();
  journal_id uuid := gen_random_uuid();
  event_id uuid := gen_random_uuid();
  amount numeric(14,2) := round(p_amount, 2);
  reserved_amount numeric(14,2);
begin
  select e.id, e.status, e.left_at
    into actor
  from employees e
  where e.id = p_actor_employee_id
    and e.company_id = p_company_id
    and e.user_id = auth.uid()
  for update;

  if actor.id is null or actor.status <> 'active' or actor.left_at is not null then
    raise exception 'The finance actor is not active in this company';
  end if;

  select * into invoice
  from invoices
  where id = p_invoice_id and company_id = p_company_id
  for update;
  if not found then raise exception 'Sales invoice was not found'; end if;
  if invoice.status <> 'draft' then
    raise exception 'An invoice advance can only be recorded while the invoice is a draft';
  end if;

  select id, party_account_head_id into customer
  from customers
  where id = invoice.customer_id and company_id = p_company_id
  for update;
  if customer.id is null then raise exception 'Customer was not found'; end if;

  if amount <= 0 then raise exception 'The advance amount must be greater than zero'; end if;

  select coalesce(sum(caa.amount), 0)::numeric(14,2) into reserved_amount
  from customer_advance_applications caa
  where caa.company_id = p_company_id
    and caa.invoice_id = p_invoice_id;
  if amount + reserved_amount > invoice.total_amount + 0.005 then
    raise exception 'The advance exceeds the invoice total';
  end if;

  select id into advance_account_id
  from account_heads
  where company_id = p_company_id and name = 'Customer Advances'
    and type = 'liability'::account_type and is_active = true
  limit 1;
  if advance_account_id is null then raise exception 'Customer Advances account is missing or inactive'; end if;

  select id into payment_account_id
  from account_heads
  where company_id = p_company_id and is_active = true and type = 'asset'::account_type
    and name = case when p_payment_mode = 'cash' then 'Cash in Hand' else 'Bank Account' end
  limit 1;
  if payment_account_id is null then raise exception 'The payment account is missing or inactive'; end if;

  insert into transaction_events (
    id, company_id, event_type, source_type, source_id, event_date,
    description, reference_number, primary_journal_id, created_by
  ) values (
    event_id, p_company_id, 'customer_advance', 'customer_advance', advance_id,
    p_received_at, 'Customer advance received for invoice ' || invoice.invoice_number,
    nullif(trim(p_reference_number), ''), journal_id, p_actor_employee_id
  );

  insert into ledger_entries (
    company_id, account_head_id, entry_type, amount, is_accountable,
    source_type, source_id, payment_mode, reference_number, description,
    journal_id, journal_line, transaction_event_id, entry_date, created_by
  ) values
    (p_company_id, payment_account_id, 'debit', amount, true, 'customer_advance', advance_id,
     p_payment_mode, nullif(trim(p_reference_number), ''), 'Customer advance received for invoice ' || invoice.invoice_number,
     journal_id, case when p_payment_mode = 'cash' then 'Cash' else 'Bank' end, event_id, p_received_at, p_actor_employee_id),
    (p_company_id, advance_account_id, 'credit', amount, true, 'customer_advance', advance_id,
     p_payment_mode, nullif(trim(p_reference_number), ''), 'Customer advance received for invoice ' || invoice.invoice_number,
     journal_id, 'Customer Advance', event_id, p_received_at, p_actor_employee_id);

  insert into customer_advances (
    id, company_id, customer_id, account_head_id, amount, payment_mode,
    reference_number, received_at, journal_id, created_by, payment_comment
  ) values (
    advance_id, p_company_id, customer.id, advance_account_id, amount, p_payment_mode,
    nullif(trim(p_reference_number), ''), p_received_at, journal_id, p_actor_employee_id,
    nullif(trim(p_payment_comment), '')
  );

  insert into customer_advance_applications (
    id, company_id, advance_id, invoice_id, amount, journal_id, created_by
  ) values (application_id, p_company_id, advance_id, p_invoice_id, amount, null, p_actor_employee_id);

  return jsonb_build_object(
    'ok', true,
    'advance_id', advance_id,
    'application_id', application_id,
    'journal_id', journal_id,
    'transaction_event_id', event_id
  );
end;
$$;

revoke all on function record_invoice_advance_payment_atomic(uuid, uuid, uuid, payment_mode, numeric, date, text, text) from public;
grant execute on function record_invoice_advance_payment_atomic(uuid, uuid, uuid, payment_mode, numeric, date, text, text) to authenticated;
