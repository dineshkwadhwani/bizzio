-- Apply BEFORE deploying the matching Transaction Report code.
-- Re-runnable. This installs the prevention function; it repairs no data.
create or replace function edit_purchase_invoice_payment_atomic(
  p_company_id uuid,
  p_actor_employee_id uuid,
  p_journal_id uuid,
  p_payload jsonb
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_payment purchase_invoice_payments%rowtype;
  v_invoice purchase_invoices%rowtype;
  v_vendor_account uuid;
  v_amount numeric(14,2) := round((p_payload->>'amount')::numeric, 2);
  v_date date := (p_payload->>'entry_date')::date;
  v_rounding numeric(14,2);
  v_settlement numeric(14,2);
  v_other_paid numeric(14,2);
  v_balance numeric;
  v_count integer;
begin
  if not exists (
    select 1 from employees e
    left join permission_templates pt on pt.id = e.permission_template_id
    where e.id = p_actor_employee_id and e.company_id = p_company_id
      and e.user_id = auth.uid() and e.status = 'active' and e.left_at is null
      and e.is_finance is true
      and coalesce((e.permission_overrides->>'edit_transactions')::boolean,
                   (pt.toggles->>'edit_transactions')::boolean, false)
  ) then
    raise exception 'Only an authorized finance manager can edit purchase payments';
  end if;
  if v_amount is null or v_amount <= 0 or v_date is null then
    raise exception 'A positive payment amount and payment date are required';
  end if;
  if nullif(p_payload->>'attachment_path', '') is not null
     and not starts_with(p_payload->>'attachment_path', p_company_id::text || '/') then
    raise exception 'The attachment path is outside this company';
  end if;

  select * into v_payment from purchase_invoice_payments
  where company_id = p_company_id and journal_id = p_journal_id;
  if not found then raise exception 'The purchase invoice payment could not be found'; end if;
  select * into v_invoice from purchase_invoices
  where company_id = p_company_id and id = v_payment.purchase_invoice_id for update;
  if not found or v_invoice.status in ('draft', 'cancelled') then
    raise exception 'The purchase invoice is not available for payment edits';
  end if;
  -- Lock in the same invoice -> payment order as payment creation.
  select * into v_payment from purchase_invoice_payments
  where company_id = p_company_id and id = v_payment.id and journal_id = p_journal_id for update;
  if not found then raise exception 'The payment changed; reload before editing'; end if;
  perform 1 from ledger_entries
  where company_id = p_company_id and journal_id = p_journal_id for update;
  select party_account_head_id into v_vendor_account from vendors
  where company_id = p_company_id and id = v_invoice.vendor_id;

  v_rounding := coalesce(v_payment.rounding_off_amount, 0);
  v_settlement := round(v_amount - v_rounding, 2);
  select count(*), coalesce(sum(case when entry_type = 'debit' then amount else -amount end), 0)
    into v_count, v_balance
  from ledger_entries where company_id = p_company_id and journal_id = p_journal_id;
  if v_count <> (case when v_rounding = 0 then 2 else 3 end) or v_balance <> 0
     or v_vendor_account is null
     or (select count(*) from ledger_entries
         where company_id = p_company_id and journal_id = p_journal_id
           and source_type = 'purchase_invoice_payment' and source_id = v_payment.id
           and transaction_event_id = v_payment.transaction_event_id
           and (
             (journal_line = 'Vendor Payable' and entry_type = 'debit'
               and account_head_id = v_vendor_account and amount = v_payment.amount - v_rounding)
             or (journal_line = 'Bank/Cash' and entry_type = 'credit' and amount = v_payment.amount)
             or (journal_line = 'Rounding Off' and v_rounding <> 0 and amount = abs(v_rounding)
               and entry_type::text = case when v_rounding > 0 then 'debit' else 'credit' end)
           )) <> v_count
     or (select count(distinct journal_line) from ledger_entries
         where company_id = p_company_id and journal_id = p_journal_id) <> v_count then
    raise exception 'Payment journal is inconsistent; repair it before editing';
  end if;
  perform 1 from transaction_events where company_id = p_company_id
    and id = v_payment.transaction_event_id and primary_journal_id = p_journal_id for update;
  if not found then raise exception 'The payment event is missing or inconsistent'; end if;

  select coalesce(sum(amount - coalesce(rounding_off_amount, 0)), 0) into v_other_paid
  from purchase_invoice_payments
  where company_id = p_company_id and purchase_invoice_id = v_invoice.id and id <> v_payment.id;
  if v_settlement <= 0 or v_other_paid + v_settlement > v_invoice.total_amount then
    raise exception 'Payment exceeds the remaining purchase invoice balance';
  end if;
  if v_amount <> v_payment.amount and v_rounding <> 0
     and v_other_paid + v_settlement <> v_invoice.total_amount then
    raise exception 'Rounding off can only be used on the final payment';
  end if;

  update ledger_entries
  set amount = case journal_line
        when 'Vendor Payable' then v_settlement
        when 'Bank/Cash' then v_amount
        when 'Rounding Off' then abs(v_rounding)
      end,
      entry_date = v_date,
      reference_number = nullif(trim(p_payload->>'reference_number'), ''),
      description = left(coalesce(nullif(trim(p_payload->>'description'), ''), 'Purchase invoice payment'), 255),
      notes = nullif(trim(p_payload->>'notes'), ''),
      attachment_path = nullif(trim(p_payload->>'attachment_path'), ''),
      attachment_name = nullif(trim(p_payload->>'attachment_name'), '')
  where company_id = p_company_id and journal_id = p_journal_id;

  update purchase_invoice_payments
  set amount = v_amount, paid_at = v_date,
      reference_number = nullif(trim(p_payload->>'reference_number'), ''),
      attachment_path = nullif(trim(p_payload->>'attachment_path'), ''),
      attachment_name = nullif(trim(p_payload->>'attachment_name'), '')
  where company_id = p_company_id and id = v_payment.id;
  update transaction_events
  set event_date = v_date,
      reference_number = nullif(trim(p_payload->>'reference_number'), ''),
      description = left(coalesce(nullif(trim(p_payload->>'description'), ''), 'Purchase invoice payment'), 255)
  where company_id = p_company_id and id = v_payment.transaction_event_id;
  update purchase_invoices
  set status = (case when v_other_paid + v_settlement >= total_amount then 'paid' else 'partially_paid' end)::purchase_invoice_status
  where company_id = p_company_id and id = v_invoice.id;

  if (select sum(case when entry_type = 'debit' then amount else -amount end)
      from ledger_entries where company_id = p_company_id and journal_id = p_journal_id) <> 0 then
    raise exception 'Payment journal is not balanced; rolling back';
  end if;
  return jsonb_build_object('ok', true, 'payment_id', v_payment.id);
end;
$$;

revoke all on function edit_purchase_invoice_payment_atomic(uuid, uuid, uuid, jsonb) from public;
grant execute on function edit_purchase_invoice_payment_atomic(uuid, uuid, uuid, jsonb) to authenticated;
