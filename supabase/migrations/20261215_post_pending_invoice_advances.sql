-- Post draft advance applications when an invoice is issued, and repair
-- applications left pending by the previous invoice-review path.
begin;

create or replace function public.post_pending_invoice_advances(p_company_id uuid, p_invoice_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_invoice record;
  v_application record;
  v_advance record;
  v_customer_account uuid;
  v_journal_id uuid;
  v_event_id uuid;
  v_settled numeric(14,2);
  v_description text;
begin
  select i.* into v_invoice from invoices i
  where i.id = p_invoice_id and i.company_id = p_company_id for update;
  if not found then raise exception 'Invoice not found while posting its advances'; end if;
  if v_invoice.status = 'draft' then raise exception 'Cannot post advances for a draft invoice'; end if;

  perform 1 from customer_advance_applications caa
  where caa.company_id = p_company_id and caa.invoice_id = p_invoice_id
  order by caa.id for update;
  select coalesce((select sum(r.amount) from receipts r
    where r.company_id = p_company_id and r.invoice_id = p_invoice_id), 0)
    + coalesce((select sum(caa.amount) from customer_advance_applications caa
      where caa.company_id = p_company_id and caa.invoice_id = p_invoice_id), 0)
  into v_settled;
  if v_settled > v_invoice.total_amount + 0.005 then
    raise exception 'Invoice % has receipts and advances exceeding its total; resolve them before posting the advance', v_invoice.invoice_number;
  end if;

  select c.party_account_head_id into v_customer_account from customers c
  where c.id = v_invoice.customer_id and c.company_id = p_company_id;
  if v_customer_account is null then raise exception 'Customer receivable account is missing for invoice %', v_invoice.invoice_number; end if;

  for v_application in
    select caa.* from customer_advance_applications caa
    where caa.company_id = p_company_id and caa.invoice_id = p_invoice_id and caa.journal_id is null
    order by caa.advance_id, caa.id
  loop
    select ca.* into v_advance from customer_advances ca
    where ca.id = v_application.advance_id and ca.company_id = p_company_id
      and ca.customer_id = v_invoice.customer_id for update;
    if not found or v_advance.account_head_id is null then
      raise exception 'Customer advance or its account is missing for invoice %', v_invoice.invoice_number;
    end if;
    if v_application.amount > v_advance.amount - coalesce(v_advance.applied_amount, 0) + 0.005 then
      raise exception 'Customer advance balance is insufficient for invoice %', v_invoice.invoice_number;
    end if;
    if exists (select 1 from ledger_entries le where le.company_id = p_company_id
      and le.source_type = 'customer_advance_application' and le.source_id = v_application.id) then
      raise exception 'An advance for invoice % has ledger entries but no application journal', v_invoice.invoice_number;
    end if;

    v_journal_id := gen_random_uuid();
    v_event_id := gen_random_uuid();
    v_description := 'Advance applied to invoice ' || v_invoice.invoice_number;
    insert into transaction_events (id, company_id, event_type, source_type, source_id, event_date, description, primary_journal_id, created_by)
    values (v_event_id, p_company_id, 'customer_advance_application', 'customer_advance_application',
      v_application.id, v_invoice.invoice_date, v_description, v_journal_id, v_application.created_by);
    insert into ledger_entries (company_id, account_head_id, entry_type, amount, is_accountable, source_type, source_id, description, journal_id, journal_line, transaction_event_id, entry_date, created_by)
    values
      (p_company_id, v_advance.account_head_id, 'debit', v_application.amount, true, 'customer_advance_application', v_application.id, v_description, v_journal_id, 'Customer Advance Applied', v_event_id, v_invoice.invoice_date, v_application.created_by),
      (p_company_id, v_customer_account, 'credit', v_application.amount, true, 'customer_advance_application', v_application.id, v_description, v_journal_id, 'Customer Receivable', v_event_id, v_invoice.invoice_date, v_application.created_by);
    update customer_advance_applications set journal_id = v_journal_id
    where id = v_application.id and company_id = p_company_id;
    update customer_advances set applied_amount = coalesce(applied_amount, 0) + v_application.amount
    where id = v_advance.id and company_id = p_company_id;
  end loop;

  if v_settled >= v_invoice.total_amount - 0.005 and v_invoice.status <> 'paid' then
    update invoices set status = 'paid'::invoice_status where id = p_invoice_id and company_id = p_company_id;
  end if;
end;
$$;

revoke all on function public.post_pending_invoice_advances(uuid, uuid) from public;

create or replace function public.post_invoice_advances_on_issue()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.status = 'draft' and new.status <> 'draft'
    and exists (select 1 from customer_advance_applications caa
      where caa.company_id = new.company_id and caa.invoice_id = new.id and caa.journal_id is null) then
    perform public.post_pending_invoice_advances(new.company_id, new.id);
  end if;
  return new;
end;
$$;

revoke all on function public.post_invoice_advances_on_issue() from public;
drop trigger if exists post_invoice_advances_on_issue on public.invoices;
create trigger post_invoice_advances_on_issue
after update of status on public.invoices
for each row execute function public.post_invoice_advances_on_issue();

do $$
declare
  v_invoice record;
begin
  for v_invoice in
    select i.id, i.company_id, i.invoice_number from invoices i
    where i.status <> 'draft'
      and exists (select 1 from customer_advance_applications caa
        where caa.company_id = i.company_id and caa.invoice_id = i.id and caa.journal_id is null)
    order by i.company_id, i.id
  loop
    if not exists (select 1 from ledger_entries le where le.company_id = v_invoice.company_id
      and le.source_type = 'invoice_issued' and le.source_id = v_invoice.id) then
      raise exception 'Invoice % has a pending advance but no invoice journal; resolve it before applying this migration', v_invoice.invoice_number;
    end if;
    perform public.post_pending_invoice_advances(v_invoice.company_id, v_invoice.id);
  end loop;
end;
$$;

commit;
