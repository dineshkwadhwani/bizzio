-- Run manually after reviewing a backup, before re-editing PIN-2026-0019.
-- No code-deploy dependency. Re-runnable; never changes cash paid or dates.
-- Confirmed cash payments equal 77744.99; the 0.01 rounding was erroneous.
begin;

do $$
declare
  v_company constant uuid := '13416c65-a6a2-4ddd-a931-16c28d3c20bd';
  v_invoice constant uuid := 'e8eff4ee-4382-4136-9ae8-9abea1541269';
  v_payment constant uuid := '8013a527-6e6c-4e34-b21a-9c6850f4c8fb';
  v_journal constant uuid := '365023ef-78bd-4753-b03e-a45e0924dcb6';
  v_event constant uuid := '857933f1-e48e-43d6-9794-9f344627d6c9';
  v_rounding numeric;
  v_count integer;
begin
  perform 1 from purchase_invoices
  where id = v_invoice and company_id = v_company
    and invoice_number = 'PIN-2026-0019' and total_amount = 77744.99
    and vendor_id = '11dc9002-2b15-4277-b38a-aa5c2b539311'
  for update;
  if not found then raise exception 'Expected PIN-2026-0019 was not found; no repair applied'; end if;

  perform 1 from purchase_invoice_payments
  where company_id = v_company and purchase_invoice_id = v_invoice
  order by id for update;
  select rounding_off_amount into v_rounding from purchase_invoice_payments
  where id = v_payment and company_id = v_company and purchase_invoice_id = v_invoice
    and amount = 67744.99 and paid_at = date '2026-12-02'
    and journal_id = v_journal and transaction_event_id = v_event;
  if not found then raise exception 'Expected payment was not found; no repair applied'; end if;
  if (select count(*) <> 2 or sum(amount) <> 77744.99
      from purchase_invoice_payments where company_id = v_company and purchase_invoice_id = v_invoice)
     or not exists (select 1 from purchase_invoice_payments
       where id = 'acc6771c-8bd2-42fd-82fe-2df90f2e29f2'
         and company_id = v_company and purchase_invoice_id = v_invoice
         and amount = 10000 and rounding_off_amount = 0) then
    raise exception 'Invoice payment totals have changed; no repair applied';
  end if;

  perform 1 from ledger_entries where company_id = v_company and journal_id = v_journal for update;
  perform 1 from transaction_events
  where company_id = v_company and id = v_event
    and primary_journal_id = v_journal and source_id = v_payment
    and event_date = date '2026-12-02'
  for update;
  if not found then raise exception 'Payment event has changed; no repair applied'; end if;

  select count(*) into v_count from ledger_entries where company_id = v_company and journal_id = v_journal;
  if exists (select 1 from ledger_entries
    where company_id = v_company and journal_id = v_journal and (
      source_type <> 'purchase_invoice_payment' or source_id is distinct from v_payment
      or transaction_event_id is distinct from v_event or entry_date <> date '2026-12-02'
      or amount <> 67744.99
      or (
        (id = '837ebe69-bea2-43bb-89d7-5d36c46b061d' and journal_line = 'Vendor Payable'
          and entry_type = 'debit' and account_head_id = '8bd43081-6174-41cd-a6ad-12bb781adf21')
        or (id = 'c80162dd-efa9-4728-809d-4cfceb22c132' and journal_line = 'Bank/Cash'
          and entry_type = 'credit' and account_head_id = 'adebf915-c9be-48dc-bace-78ae33cb60f7')
        or (id = '7285714c-eedc-420d-9544-ffc2aab1ea5a' and journal_line = 'Rounding Off'
          and entry_type = 'debit' and account_head_id = '9a15878c-7eea-471a-8274-77055fc1ef44')
      ) is not true
    )) then
    raise exception 'Journal no longer matches the diagnosed incident; no repair applied';
  end if;

  if v_rounding = 0 and v_count = 2 and not exists (
    select 1 from ledger_entries where company_id = v_company and journal_id = v_journal
      and journal_line = 'Rounding Off'
  ) then
    raise notice 'PIN-2026-0019 payment is already repaired';
    return;
  end if;
  if v_rounding <> 0.01 or v_count <> 3 then
    raise exception 'Unexpected rounding or journal line count; no repair applied';
  end if;

  delete from ledger_entries
  where company_id = v_company and journal_id = v_journal
    and id = '7285714c-eedc-420d-9544-ffc2aab1ea5a';
  update purchase_invoice_payments set rounding_off_amount = 0
  where company_id = v_company and id = v_payment;
  update purchase_invoices set status = 'paid'
  where company_id = v_company and id = v_invoice;

  if (select sum(case when entry_type = 'debit' then amount else -amount end)
      from ledger_entries where company_id = v_company and journal_id = v_journal) <> 0 then
    raise exception 'Repaired journal is not balanced; rolling back';
  end if;
end;
$$;

commit;

-- Expected: two lines of 67744.99, debit = credit; company difference = 0.
select journal_line, entry_type, amount, entry_date
from ledger_entries
where company_id = '13416c65-a6a2-4ddd-a931-16c28d3c20bd'
  and journal_id = '365023ef-78bd-4753-b03e-a45e0924dcb6';

select sum(case when entry_type = 'debit' then amount else -amount end) as difference
from ledger_entries
where company_id = '13416c65-a6a2-4ddd-a931-16c28d3c20bd'
  and entry_date <= date '2026-12-15';
