-- Apply BEFORE deploying the matching purchase-invoice edit form/API.
-- Re-runnable function replacement; changes no existing financial records.
-- Cash paid and signed rounding must be validated and posted separately.
create or replace function post_atomic_purchase_invoice_edit_with_payments(
  p_company_id uuid,
  p_actor_employee_id uuid,
  p_document_id uuid,
  p_payload jsonb,
  p_lines jsonb,
  p_issue_postings jsonb,
  p_payments jsonb
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_invoice purchase_invoices%rowtype;
  v_payment purchase_invoice_payments%rowtype;
  v_item jsonb;
  v_ids uuid[] := '{}'::uuid[];
  v_id uuid;
  v_amount numeric(14,2);
  v_rounding numeric(14,2);
  v_total numeric(14,2) := round((p_payload->>'total_amount')::numeric, 2);
  v_settled numeric(14,2);
  v_vendor_account uuid;
  v_bank_account uuid;
  v_rounding_account uuid;
  v_journal uuid;
  v_event uuid;
  v_date date;
  v_description text;
  v_status purchase_invoice_status;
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
  select * into v_invoice from purchase_invoices
  where company_id = p_company_id and id = p_document_id for update;
  if not found or v_invoice.status = 'cancelled' then
    raise exception 'Purchase invoice was not found or is cancelled';
  end if;
  if v_total is null or v_total < 0 then raise exception 'A valid invoice total is required'; end if;
  if jsonb_typeof(p_payments) is distinct from 'array' then
    raise exception 'Payment edits must be an array';
  end if;
  perform 1 from purchase_invoice_payments
  where company_id = p_company_id and purchase_invoice_id = p_document_id
  order by id for update;
  select party_account_head_id into v_vendor_account from vendors
  where company_id = p_company_id and id = v_invoice.vendor_id;
  if v_vendor_account is null then raise exception 'Vendor payable account is missing'; end if;
  if nullif(p_payload->>'vendor_id', '')::uuid is distinct from v_invoice.vendor_id then
    raise exception 'The vendor cannot be changed while editing recorded payments';
  end if;

  for v_item in select value from jsonb_array_elements(p_payments) loop
    v_id := (v_item->>'id')::uuid;
    if v_id = any(v_ids) then raise exception 'A payment was submitted more than once'; end if;
    v_ids := array_append(v_ids, v_id);
    select * into v_payment from purchase_invoice_payments
    where company_id = p_company_id and purchase_invoice_id = p_document_id and id = v_id;
    if not found then raise exception 'A payment does not belong to this purchase invoice'; end if;
    v_amount := round((v_item->>'amount')::numeric, 2);
    v_rounding := round(coalesce((v_item->>'rounding_off_amount')::numeric, v_payment.rounding_off_amount, 0), 2);
    if v_amount is null or v_amount <= 0 or v_amount - v_rounding <= 0 then
      raise exception 'Payment and settlement amounts must be greater than zero';
    end if;
    if coalesce(v_item->>'payment_mode', '') not in ('cash', 'cheque', 'bank_transfer')
       or nullif(v_item->>'paid_at', '')::date is null then
      raise exception 'A valid payment mode and date are required';
    end if;
    if nullif(v_item->>'attachment_path', '') is not null
       and not starts_with(v_item->>'attachment_path', p_company_id::text || '/') then
      raise exception 'The attachment path is outside this company';
    end if;
  end loop;

  select coalesce(sum(
    coalesce(round((edited.item->>'amount')::numeric, 2), pip.amount)
    - coalesce(round((edited.item->>'rounding_off_amount')::numeric, 2), pip.rounding_off_amount, 0)
  ), 0) into v_settled
  from purchase_invoice_payments pip
  left join lateral (
    select value as item from jsonb_array_elements(p_payments)
    where (value->>'id')::uuid = pip.id
  ) edited on true
  where pip.company_id = p_company_id and pip.purchase_invoice_id = p_document_id;
  if v_settled > v_total then
    raise exception 'Payments after rounding off cannot exceed the revised purchase invoice total';
  end if;
  v_status := case when v_settled >= v_total then 'paid'::purchase_invoice_status
                   when v_settled > 0 then 'partially_paid'::purchase_invoice_status
                   else 'received'::purchase_invoice_status end;

  perform post_atomic_document_operation(
    'purchase_invoice_edit', p_company_id, p_actor_employee_id, p_document_id,
    p_payload || jsonb_build_object('status', v_status), p_lines, p_issue_postings, null
  );
  v_description := 'Payment for purchase invoice ' || v_invoice.invoice_number;
  for v_item in select value from jsonb_array_elements(p_payments) loop
    select * into v_payment from purchase_invoice_payments
    where company_id = p_company_id and id = (v_item->>'id')::uuid;
    v_amount := round((v_item->>'amount')::numeric, 2);
    v_rounding := round(coalesce((v_item->>'rounding_off_amount')::numeric, v_payment.rounding_off_amount, 0), 2);
    v_date := (v_item->>'paid_at')::date;
    if v_amount = v_payment.amount
       and v_rounding = coalesce(v_payment.rounding_off_amount, 0)
       and v_date = v_payment.paid_at
       and (v_item->>'payment_mode') = v_payment.payment_mode::text
       and nullif(v_item->>'reference_number', '') is not distinct from v_payment.reference_number
       and nullif(v_item->>'attachment_path', '') is not distinct from v_payment.attachment_path
       and nullif(v_item->>'attachment_name', '') is not distinct from v_payment.attachment_name then
      continue;
    end if;
    if v_rounding <> 0 and (v_amount <> v_payment.amount
       or v_rounding <> coalesce(v_payment.rounding_off_amount, 0))
       and v_settled <> v_total then
      raise exception 'Rounding off can only be used on the final payment';
    end if;
    select id into v_bank_account from account_heads
    where company_id = p_company_id and is_active = true and type = 'asset'
      and name = case when v_item->>'payment_mode' = 'cash' then 'Cash in Hand' else 'Bank Account' end;
    if not found then raise exception 'The payment account is missing or inactive'; end if;
    if v_rounding <> 0 then
      select id into v_rounding_account from account_heads
      where company_id = p_company_id and is_active = true and type = 'expense' and name = 'Rounding Off';
      if not found then raise exception 'The Rounding Off account is missing or inactive'; end if;
    end if;

    v_journal := v_payment.journal_id;
    v_event := v_payment.transaction_event_id;
    if v_journal is null then
      select le.journal_id, le.transaction_event_id into v_journal, v_event
      from ledger_entries le where le.company_id = p_company_id
        and le.source_type = 'purchase_invoice_payment' and le.source_id = v_payment.id
      order by le.created_at limit 1;
    end if;
    v_journal := coalesce(v_journal, gen_random_uuid());
    v_event := coalesce(v_event, gen_random_uuid());
    insert into transaction_events (
      id, company_id, event_type, source_type, source_id, event_date,
      description, reference_number, primary_journal_id, created_by
    ) values (
      v_event, p_company_id, 'purchase_invoice_payment', 'purchase_invoice_payment',
      v_payment.id, v_date, v_description, nullif(v_item->>'reference_number', ''), v_journal, p_actor_employee_id
    ) on conflict (id) do update
      set event_date = excluded.event_date, description = excluded.description,
          reference_number = excluded.reference_number, primary_journal_id = excluded.primary_journal_id
      where transaction_events.company_id = p_company_id;
    if not found then raise exception 'The payment event belongs to a different company'; end if;
    delete from ledger_entries le where le.company_id = p_company_id and le.journal_id = v_journal;
    insert into ledger_entries (
      company_id, account_head_id, entry_type, amount, is_accountable, source_type, source_id,
      payment_mode, reference_number, description, journal_id, journal_line, transaction_event_id,
      entry_date, created_by, attachment_path, attachment_name
    )
    select p_company_id, posting.account_id, posting.direction::ledger_entry_type, posting.amount,
      true, 'purchase_invoice_payment', v_payment.id, (v_item->>'payment_mode')::payment_mode,
      nullif(v_item->>'reference_number', ''), v_description, v_journal, posting.label, v_event,
      v_date, p_actor_employee_id, nullif(v_item->>'attachment_path', ''), nullif(v_item->>'attachment_name', '')
    from (values
      (v_vendor_account, 'debit', v_amount - v_rounding, 'Vendor Payable'),
      (v_bank_account, 'credit', v_amount, 'Bank/Cash'),
      (v_rounding_account, case when v_rounding > 0 then 'debit' else 'credit' end, abs(v_rounding), 'Rounding Off')
    ) as posting(account_id, direction, amount, label)
    where posting.amount > 0;
    update purchase_invoice_payments
    set amount = v_amount, rounding_off_amount = v_rounding,
        payment_mode = (v_item->>'payment_mode')::payment_mode,
        reference_number = nullif(v_item->>'reference_number', ''), paid_at = v_date,
        attachment_path = nullif(v_item->>'attachment_path', ''),
        attachment_name = nullif(v_item->>'attachment_name', ''),
        journal_id = v_journal, transaction_event_id = v_event
    where company_id = p_company_id and id = v_payment.id;
    if (select sum(case when entry_type = 'debit' then amount else -amount end)
        from ledger_entries where company_id = p_company_id and journal_id = v_journal) <> 0 then
      raise exception 'Payment journal is not balanced; rolling back';
    end if;
  end loop;
  return jsonb_build_object('ok', true, 'document_id', p_document_id);
end;
$$;

revoke all on function post_atomic_purchase_invoice_edit_with_payments(uuid, uuid, uuid, jsonb, jsonb, jsonb, jsonb) from public;
grant execute on function post_atomic_purchase_invoice_edit_with_payments(uuid, uuid, uuid, jsonb, jsonb, jsonb, jsonb) to authenticated;
