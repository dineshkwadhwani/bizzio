-- Allow the advance receipt attached to a draft invoice to be edited before
-- the invoice is reviewed and the advance application is posted.

create or replace function edit_invoice_advance_payment_atomic(
  p_company_id uuid,
  p_actor_employee_id uuid,
  p_invoice_id uuid,
  p_advance_id uuid,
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
  application record;
  advance record;
  payment_account_id uuid;
  advance_account_id uuid;
  old_event_id uuid;
  advance_amount numeric(14,2) := round(p_amount, 2);
  reserved_amount numeric(14,2);
  v_description text;
begin
  select e.id, e.status, e.left_at into actor
  from employees e
  where e.id = p_actor_employee_id and e.company_id = p_company_id and e.user_id = auth.uid()
  for update;
  if actor.id is null or actor.status <> 'active' or actor.left_at is not null then
    raise exception 'The finance actor is not active in this company';
  end if;

  select i.* into invoice from invoices i
  where i.id = p_invoice_id and i.company_id = p_company_id for update;
  if not found then raise exception 'Sales invoice was not found'; end if;
  if invoice.status <> 'draft' then
    raise exception 'An invoice advance can only be edited while the invoice is a draft';
  end if;

  select caa.* into application
  from customer_advance_applications caa
  where caa.company_id = p_company_id
    and caa.invoice_id = p_invoice_id
    and caa.advance_id = p_advance_id
  order by caa.created_at desc
  limit 1
  for update;
  if not found then raise exception 'The invoice advance application was not found'; end if;
  if application.journal_id is not null then
    raise exception 'The advance application has already been posted and cannot be edited';
  end if;

  select ca.* into advance from customer_advances ca
  where ca.id = p_advance_id and ca.company_id = p_company_id and ca.customer_id = invoice.customer_id
  for update;
  if not found then raise exception 'The customer advance was not found'; end if;
  if advance_amount <= 0 then raise exception 'The advance amount must be greater than zero'; end if;

  select coalesce(sum(other_app.amount), 0)::numeric(14,2) into reserved_amount
  from customer_advance_applications other_app
  where other_app.company_id = p_company_id
    and other_app.invoice_id = p_invoice_id
    and other_app.id <> application.id;
  if advance_amount + reserved_amount > invoice.total_amount + 0.005 then
    raise exception 'The advance exceeds the invoice total';
  end if;

  select a.id into advance_account_id from account_heads a
  where a.company_id = p_company_id and a.name = 'Customer Advances'
    and a.type = 'liability'::account_type and a.is_active = true limit 1;
  if advance_account_id is null then raise exception 'Customer Advances account is missing or inactive'; end if;

  select a.id into payment_account_id from account_heads a
  where a.company_id = p_company_id and a.is_active = true and a.type = 'asset'::account_type
    and a.name = case when p_payment_mode = 'cash' then 'Cash in Hand' else 'Bank Account' end limit 1;
  if payment_account_id is null then raise exception 'The payment account is missing or inactive'; end if;

  select le.transaction_event_id into old_event_id
  from ledger_entries le
  where le.company_id = p_company_id and le.journal_id = advance.journal_id
  order by le.created_at
  limit 1;
  if advance.journal_id is null or old_event_id is null then
    raise exception 'The advance journal could not be found';
  end if;

  v_description := 'Customer advance received for invoice ' || invoice.invoice_number;
  delete from ledger_entries le where le.company_id = p_company_id and le.journal_id = advance.journal_id;

  update transaction_events
  set event_date = p_received_at,
      description = v_description,
      reference_number = nullif(trim(p_reference_number), ''),
      primary_journal_id = advance.journal_id
  where id = old_event_id and company_id = p_company_id;

  insert into ledger_entries (company_id, account_head_id, entry_type, amount, is_accountable, source_type, source_id, payment_mode, reference_number, description, journal_id, journal_line, transaction_event_id, entry_date, created_by)
  values
    (p_company_id, payment_account_id, 'debit', advance_amount, true, 'customer_advance', advance.id, p_payment_mode, nullif(trim(p_reference_number), ''), v_description, advance.journal_id, case when p_payment_mode = 'cash' then 'Cash' else 'Bank' end, old_event_id, p_received_at, p_actor_employee_id),
    (p_company_id, advance_account_id, 'credit', advance_amount, true, 'customer_advance', advance.id, p_payment_mode, nullif(trim(p_reference_number), ''), v_description, advance.journal_id, 'Customer Advance', old_event_id, p_received_at, p_actor_employee_id);

  update customer_advances
  set account_head_id = advance_account_id,
      amount = advance_amount,
      payment_mode = p_payment_mode,
      reference_number = nullif(trim(p_reference_number), ''),
      received_at = p_received_at,
      payment_comment = nullif(trim(p_payment_comment), '')
  where id = advance.id and company_id = p_company_id;

  update customer_advance_applications
  set amount = advance_amount
  where id = application.id and company_id = p_company_id;

  return jsonb_build_object('ok', true, 'advance_id', advance.id, 'application_id', application.id, 'journal_id', advance.journal_id, 'transaction_event_id', old_event_id);
end;
$$;

revoke all on function edit_invoice_advance_payment_atomic(uuid, uuid, uuid, uuid, payment_mode, numeric, date, text, text) from public;
grant execute on function edit_invoice_advance_payment_atomic(uuid, uuid, uuid, uuid, payment_mode, numeric, date, text, text) to authenticated;
