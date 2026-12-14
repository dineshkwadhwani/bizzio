-- Keep the original advance receipt intact and release any excess application
-- when an invoice is reduced. All document and ledger changes are transactional.
create or replace function public.edit_invoice_with_advances_atomic(
  p_company_id uuid,
  p_actor_employee_id uuid,
  p_invoice_id uuid,
  p_expected_status text,
  p_payload jsonb,
  p_lines jsonb
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  actor record;
  invoice record;
  application record;
  v_total numeric(14,2);
  v_applied numeric(14,2);
  v_excess numeric(14,2);
  v_release numeric(14,2);
  v_remaining numeric(14,2);
  v_event_id uuid;
  v_count integer;
  v_status text;
  v_customer_account uuid;
  v_sales_account uuid;
  v_gst_account uuid;
  v_postings jsonb := '[]'::jsonb;
  v_document_payload jsonb;
  v_issue_metadata jsonb;
  v_metadata jsonb;
begin
  select e.*, coalesce(pt.toggles, '{}'::jsonb) as toggles into actor
  from employees e
  left join permission_templates pt on pt.id = e.permission_template_id
  where e.id = p_actor_employee_id and e.company_id = p_company_id
    and e.user_id = auth.uid()
  for update of e;
  if actor.id is null or actor.status <> 'active' or actor.left_at is not null
    or actor.is_operations is not true
    or not coalesce((actor.permission_overrides->>'operations_sales_invoices')::boolean, (actor.toggles->>'operations_sales_invoices')::boolean, false)
    or not coalesce((actor.permission_overrides->>'edit_invoices')::boolean, (actor.toggles->>'edit_invoices')::boolean, false) then
    raise exception 'The invoice edit actor is not authorized';
  end if;

  select i.* into invoice from invoices i
  where i.id = p_invoice_id and i.company_id = p_company_id for update;
  if not found then raise exception 'Sales invoice was not found'; end if;
  if invoice.status::text <> p_expected_status then raise exception 'The invoice status changed. Reload and try again'; end if;
  if invoice.status = 'paid' then
    if actor.is_finance is not true or not coalesce((actor.permission_overrides->>'edit_transactions')::boolean, (actor.toggles->>'edit_transactions')::boolean, false) then
      raise exception 'Paid invoices can only be edited by a finance manager';
    end if;
  elsif invoice.created_by is distinct from p_actor_employee_id then
    raise exception 'Only the invoice creator can edit an unpaid invoice';
  end if;
  if exists (select 1 from receipts r where r.company_id = p_company_id and r.invoice_id = p_invoice_id) then
    raise exception 'Line items cannot be changed after a receipt has been posted';
  end if;
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'An invoice must have at least one line item';
  end if;
  v_total := round((p_payload->>'total_amount')::numeric, 2);
  if v_total is null or v_total < 0 then raise exception 'Invalid invoice total'; end if;
  if exists (
    select 1 from jsonb_array_elements(p_lines) l
    where nullif(trim(l->>'description'), '') is null
      or l->>'qty' is null or l->>'rate' is null or l->>'gst_percent' is null or l->>'gst_type' is null
      or l->>'line_total' is null or l->>'cgst_amount' is null or l->>'sgst_amount' is null or l->>'igst_amount' is null
      or (l->>'qty')::numeric <= 0 or (l->>'rate')::numeric < 0
      or (l->>'gst_percent')::numeric not between 0 and 100
      or l->>'gst_type' not in ('cgst_sgst', 'igst')
      or abs((l->>'line_total')::numeric - round((l->>'qty')::numeric * (l->>'rate')::numeric, 2)
        - round(round((l->>'qty')::numeric * (l->>'rate')::numeric, 2) * (l->>'gst_percent')::numeric / 100, 2)) > 0.01
      or abs((l->>'cgst_amount')::numeric - case when l->>'gst_type' = 'cgst_sgst' then round(round(round((l->>'qty')::numeric * (l->>'rate')::numeric, 2) * (l->>'gst_percent')::numeric / 100, 2) / 2, 2) else 0 end) > 0.01
      or abs((l->>'sgst_amount')::numeric - case when l->>'gst_type' = 'cgst_sgst' then round(round(round((l->>'qty')::numeric * (l->>'rate')::numeric, 2) * (l->>'gst_percent')::numeric / 100, 2) / 2, 2) else 0 end) > 0.01
      or abs((l->>'igst_amount')::numeric - case when l->>'gst_type' = 'igst' then round(round((l->>'qty')::numeric * (l->>'rate')::numeric, 2) * (l->>'gst_percent')::numeric / 100, 2) else 0 end) > 0.01
      or (l->>'line_total')::numeric < 0 or (l->>'cgst_amount')::numeric < 0
      or (l->>'sgst_amount')::numeric < 0 or (l->>'igst_amount')::numeric < 0
  ) or (p_payload->>'base_amount') is null
    or abs((select round(sum((l->>'qty')::numeric * (l->>'rate')::numeric), 2) from jsonb_array_elements(p_lines) l) - (p_payload->>'base_amount')::numeric) > 0.01
    or (select round(sum((l->>'cgst_amount')::numeric + (l->>'sgst_amount')::numeric + (l->>'igst_amount')::numeric), 2) from jsonb_array_elements(p_lines) l) is distinct from (p_payload->>'gst_amount')::numeric
    or (select round(sum((l->>'line_total')::numeric), 2) from jsonb_array_elements(p_lines) l) is distinct from v_total then
    raise exception 'Invoice line amounts do not match the invoice total';
  end if;
  if p_payload ? 'invoice_number' and nullif(trim(p_payload->>'invoice_number'), '') is null then
    raise exception 'Invoice number cannot be empty';
  end if;
  if invoice.status <> 'draft' and p_payload ? 'invoice_number'
    and p_payload->>'invoice_number' is distinct from invoice.invoice_number then
    raise exception 'The sales invoice number can only be changed while the invoice is a draft';
  end if;

  perform 1 from customer_advance_applications caa
  where caa.company_id = p_company_id and caa.invoice_id = p_invoice_id
  order by caa.id for update;
  select coalesce(sum(caa.amount), 0) into v_applied
  from customer_advance_applications caa
  where caa.company_id = p_company_id and caa.invoice_id = p_invoice_id;
  if v_applied = 0 then raise exception 'The invoice advance changed. Reload and try again'; end if;
  v_excess := greatest(0, v_applied - v_total);

  for application in
    select caa.* from customer_advance_applications caa
    where caa.company_id = p_company_id and caa.invoice_id = p_invoice_id
    order by caa.created_at desc, caa.id desc
  loop
    exit when v_excess <= 0;
    v_release := least(v_excess, application.amount);
    v_remaining := application.amount - v_release;
    if application.journal_id is not null then
      perform 1 from customer_advances ca
      where ca.id = application.advance_id and ca.company_id = p_company_id
        and ca.customer_id = invoice.customer_id and ca.applied_amount >= v_release
      for update;
      if not found then raise exception 'The customer advance balance is inconsistent'; end if;
      select count(*), min(le.transaction_event_id::text)::uuid into v_count, v_event_id
      from ledger_entries le
      where le.company_id = p_company_id and le.journal_id = application.journal_id
        and le.source_type = 'customer_advance_application' and le.source_id = application.id
        and le.amount = application.amount
        and ((le.journal_line = 'Customer Advance Applied' and le.entry_type = 'debit')
          or (le.journal_line = 'Customer Receivable' and le.entry_type = 'credit'));
      if v_count <> 2 then raise exception 'The advance application journal is inconsistent'; end if;
      if (select count(*) from ledger_entries le where le.company_id = p_company_id and le.journal_id = application.journal_id) <> 2
        or not exists (select 1 from ledger_entries le where le.company_id = p_company_id and le.journal_id = application.journal_id and le.journal_line = 'Customer Advance Applied' and le.entry_type = 'debit')
        or not exists (select 1 from ledger_entries le where le.company_id = p_company_id and le.journal_id = application.journal_id and le.journal_line = 'Customer Receivable' and le.entry_type = 'credit')
        or v_event_id is null
        or exists (select 1 from ledger_entries le where le.company_id = p_company_id and le.journal_id = application.journal_id and le.transaction_event_id is distinct from v_event_id) then
        raise exception 'The advance application journal is inconsistent';
      end if;
      if v_remaining = 0 then
        if exists (select 1 from transaction_event_attachments tea where tea.company_id = p_company_id and tea.transaction_event_id = v_event_id)
          or exists (select 1 from ledger_entries le where le.company_id = p_company_id and le.journal_id = application.journal_id and le.attachment_path is not null) then
          raise exception 'An advance application has attachments and cannot be removed automatically';
        end if;
        delete from ledger_entries le where le.company_id = p_company_id and le.journal_id = application.journal_id;
        if v_event_id is not null then
          delete from transaction_events te where te.company_id = p_company_id and te.id = v_event_id;
        end if;
      else
        update ledger_entries le set amount = v_remaining
        where le.company_id = p_company_id and le.journal_id = application.journal_id;
      end if;
      update customer_advances ca set applied_amount = ca.applied_amount - v_release
      where ca.id = application.advance_id and ca.company_id = p_company_id;
    end if;
    if v_remaining = 0 then
      delete from customer_advance_applications caa where caa.id = application.id and caa.company_id = p_company_id;
    else
      update customer_advance_applications caa set amount = v_remaining
      where caa.id = application.id and caa.company_id = p_company_id;
    end if;
    v_excess := v_excess - v_release;
  end loop;

  if invoice.status <> 'draft' then
    select coalesce(jsonb_agg(jsonb_build_object(
      'journal_line', le.journal_line, 'attachment_path', le.attachment_path,
      'attachment_name', le.attachment_name, 'attachment_bucket', le.attachment_bucket, 'notes', le.notes
    )), '[]'::jsonb) into v_issue_metadata
    from ledger_entries le
    where le.company_id = p_company_id and le.source_type = 'invoice_issued' and le.source_id = p_invoice_id
      and (le.attachment_path is not null or le.notes is not null);
    select c.party_account_head_id into v_customer_account from customers c
    where c.id = invoice.customer_id and c.company_id = p_company_id;
    select a.id into v_sales_account from account_heads a
    where a.company_id = p_company_id and a.name = 'Sales Income' and a.type = 'income' and a.is_active limit 1;
    select a.id into v_gst_account from account_heads a
    where a.company_id = p_company_id and a.name = 'GST Payable' and a.type = 'liability' and a.is_active limit 1;
    if v_customer_account is null or v_sales_account is null or v_gst_account is null then
      raise exception 'Sales Income, GST Payable, or customer receivable account is missing';
    end if;
    v_postings := jsonb_build_array(jsonb_build_object(
      'source_type', 'invoice_issued', 'event_type', 'invoice_issued',
      'entry_date', coalesce(p_payload->>'invoice_date', invoice.invoice_date::text),
      'description', 'Invoice — ' || coalesce(p_payload->>'title', invoice.title),
      'lines', jsonb_build_array(
        jsonb_build_object('account_head_id', v_customer_account, 'amount', v_total, 'entry_type', 'debit', 'label', 'Customer Receivable'),
        jsonb_build_object('account_head_id', v_sales_account, 'amount', (p_payload->>'base_amount')::numeric, 'entry_type', 'credit', 'label', 'Sales Income'),
        jsonb_build_object('account_head_id', v_gst_account, 'amount', (p_payload->>'gst_amount')::numeric, 'entry_type', 'credit', 'label', 'GST Payable')
      )
    ));
  end if;
  select coalesce(sum(caa.amount), 0) into v_applied
  from customer_advance_applications caa
  where caa.company_id = p_company_id and caa.invoice_id = p_invoice_id and caa.journal_id is not null;
  v_status := case
    when invoice.status = 'draft' then 'draft'
    when v_applied >= v_total then 'paid'
    when invoice.status = 'paid' then 'sent'
    else invoice.status::text
  end;
  select coalesce(jsonb_object_agg(entry.key, entry.value), '{}'::jsonb) into v_document_payload
  from jsonb_each(p_payload) entry
  where entry.key in ('title', 'invoice_date', 'base_amount', 'gst_amount', 'total_amount', 'attachment_path', 'attachment_name');
  perform post_atomic_document_operation('sales_invoice_edit', p_company_id, p_actor_employee_id, p_invoice_id,
    v_document_payload || jsonb_build_object('status', v_status), p_lines, v_postings, null);
  for v_metadata in select value from jsonb_array_elements(coalesce(v_issue_metadata, '[]'::jsonb)) loop
    update ledger_entries le set attachment_path = v_metadata->>'attachment_path',
      attachment_name = v_metadata->>'attachment_name', attachment_bucket = v_metadata->>'attachment_bucket',
      notes = v_metadata->>'notes'
    where le.company_id = p_company_id and le.source_type = 'invoice_issued'
      and le.source_id = p_invoice_id and le.journal_line = v_metadata->>'journal_line';
    get diagnostics v_count = row_count;
    if v_count <> 1 then raise exception 'Invoice journal attachments or notes could not be preserved'; end if;
  end loop;
  if p_payload ? 'invoice_number' then
    update invoices set invoice_number = trim(p_payload->>'invoice_number')
    where id = p_invoice_id and company_id = p_company_id;
  end if;
  return jsonb_build_object('ok', true, 'document_id', p_invoice_id);
end;
$$;

revoke all on function public.edit_invoice_with_advances_atomic(uuid, uuid, uuid, text, jsonb, jsonb) from public;
grant execute on function public.edit_invoice_with_advances_atomic(uuid, uuid, uuid, text, jsonb, jsonb) to authenticated;
