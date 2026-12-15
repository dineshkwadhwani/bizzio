-- Run manually AFTER 20261215_repair_pin_2026_0019_payment.sql.
-- No code-deploy dependency. Supersedes that repair's cash/rounding assumption:
-- the owner clarified that the second cash payment was 67745.00.
-- Re-runnable; preserves the payable settlement, references and dates.
begin;

do $$
declare
  v_company constant uuid := '13416c65-a6a2-4ddd-a931-16c28d3c20bd';
  v_invoice constant uuid := 'e8eff4ee-4382-4136-9ae8-9abea1541269';
  v_payment constant uuid := '8013a527-6e6c-4e34-b21a-9c6850f4c8fb';
  v_journal constant uuid := '365023ef-78bd-4753-b03e-a45e0924dcb6';
  v_event constant uuid := '857933f1-e48e-43d6-9794-9f344627d6c9';
  v_amount numeric;
  v_rounding numeric;
  v_count integer;
begin
  perform 1 from purchase_invoices
  where company_id = v_company and id = v_invoice
    and invoice_number = 'PIN-2026-0019' and total_amount = 77744.99
    and vendor_id = '11dc9002-2b15-4277-b38a-aa5c2b539311'
  for update;
  if not found then raise exception 'Expected PIN-2026-0019 was not found'; end if;

  perform 1 from purchase_invoice_payments
  where company_id = v_company and purchase_invoice_id = v_invoice
  order by id for update;
  select amount, rounding_off_amount into v_amount, v_rounding
  from purchase_invoice_payments
  where company_id = v_company and id = v_payment and purchase_invoice_id = v_invoice
    and paid_at = date '2026-12-02' and journal_id = v_journal
    and transaction_event_id = v_event;
  if not found then raise exception 'Expected purchase payment was not found'; end if;
  if (select count(*) <> 2 from purchase_invoice_payments
      where company_id = v_company and purchase_invoice_id = v_invoice)
     or not exists (select 1 from purchase_invoice_payments
       where company_id = v_company and purchase_invoice_id = v_invoice
         and id = 'acc6771c-8bd2-42fd-82fe-2df90f2e29f2'
         and amount = 10000 and rounding_off_amount = 0) then
    raise exception 'Invoice payments have changed; no correction applied';
  end if;
  if not ((v_amount = 67744.99 and v_rounding = 0)
       or (v_amount = 67745.00 and v_rounding = 0.01)) then
    raise exception 'Unexpected cash/rounding amounts; no correction applied';
  end if;

  perform 1 from ledger_entries
  where company_id = v_company and journal_id = v_journal for update;
  perform 1 from transaction_events
  where company_id = v_company and id = v_event and source_id = v_payment
    and primary_journal_id = v_journal and event_date = date '2026-12-02'
  for update;
  if not found then raise exception 'Payment event has changed; no correction applied'; end if;

  select count(*) into v_count from ledger_entries
  where company_id = v_company and journal_id = v_journal;
  if v_count <> (case when v_rounding = 0 then 2 else 3 end)
     or exists (select 1 from ledger_entries
       where company_id = v_company and journal_id = v_journal and (
         source_type <> 'purchase_invoice_payment' or source_id is distinct from v_payment
         or transaction_event_id is distinct from v_event or entry_date <> date '2026-12-02'
         or (
           (id = '837ebe69-bea2-43bb-89d7-5d36c46b061d' and journal_line = 'Vendor Payable'
             and entry_type = 'debit' and amount = 67744.99
             and account_head_id = '8bd43081-6174-41cd-a6ad-12bb781adf21')
           or (id = 'c80162dd-efa9-4728-809d-4cfceb22c132' and journal_line = 'Bank/Cash'
             and entry_type = 'credit' and amount = v_amount
             and account_head_id = 'adebf915-c9be-48dc-bace-78ae33cb60f7')
           or (id = '7285714c-eedc-420d-9544-ffc2aab1ea5a' and journal_line = 'Rounding Off'
             and entry_type = 'debit' and amount = 0.01 and v_rounding = 0.01
             and account_head_id = '9a15878c-7eea-471a-8274-77055fc1ef44')
         ) is not true
       )) then
    raise exception 'Journal does not match the expected repaired state; no correction applied';
  end if;
  if v_rounding = 0.01 then
    raise notice 'PIN-2026-0019 cash and rounding are already corrected';
    return;
  end if;

  perform 1 from account_heads where company_id = v_company
    and id = '9a15878c-7eea-471a-8274-77055fc1ef44'
    and name = 'Rounding Off' and type = 'expense' and is_active = true;
  if not found then raise exception 'Expected active Rounding Off account was not found'; end if;

  update ledger_entries set amount = 67745.00
  where company_id = v_company and id = 'c80162dd-efa9-4728-809d-4cfceb22c132';
  insert into ledger_entries (
    id, company_id, account_head_id, entry_type, amount, is_accountable,
    source_type, source_id, payment_mode, reference_number, description, notes,
    journal_id, journal_line, transaction_event_id, entry_date, created_by
  )
  select '7285714c-eedc-420d-9544-ffc2aab1ea5a', company_id,
    '9a15878c-7eea-471a-8274-77055fc1ef44', 'debit', 0.01, is_accountable,
    source_type, source_id, payment_mode, reference_number, description, notes,
    journal_id, 'Rounding Off', transaction_event_id, entry_date, created_by
  from ledger_entries
  where company_id = v_company and id = 'c80162dd-efa9-4728-809d-4cfceb22c132';
  update purchase_invoice_payments set amount = 67745.00, rounding_off_amount = 0.01
  where company_id = v_company and id = v_payment;
  update purchase_invoices set status = 'paid'
  where company_id = v_company and id = v_invoice;

  if (select sum(case when entry_type = 'debit' then amount else -amount end)
      from ledger_entries where company_id = v_company and journal_id = v_journal) <> 0 then
    raise exception 'Corrected journal is not balanced; rolling back';
  end if;
end;
$$;

commit;

-- Expected: Dr Vendor Payable 67744.99; Dr Rounding Off 0.01; Cr Bank/Cash 67745.00.
select journal_line, entry_type, amount, entry_date
from ledger_entries
where company_id = '13416c65-a6a2-4ddd-a931-16c28d3c20bd'
  and journal_id = '365023ef-78bd-4753-b03e-a45e0924dcb6';

select amount, rounding_off_amount, paid_at
from purchase_invoice_payments
where company_id = '13416c65-a6a2-4ddd-a931-16c28d3c20bd'
  and id = '8013a527-6e6c-4e34-b21a-9c6850f4c8fb';
