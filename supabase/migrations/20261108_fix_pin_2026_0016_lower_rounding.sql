-- Correct the lower-side rounding on PIN-2026-0016.
-- The company paid 112,565.00 against an invoice total of 112,565.26;
-- the missing -0.26 rounding adjustment must clear the remaining payable.
-- This migration is deliberately guarded so it cannot alter a different
-- invoice or silently apply twice.

do $$
declare
  v_company_id uuid := '13416c65-a6a2-4ddd-a931-16c28d3c20bd';
  v_invoice_id uuid;
  v_payment_id uuid;
  v_journal_id uuid;
  v_rounding_account_id uuid;
  v_vendor_entry_id uuid;
  v_bank_entry_id uuid;
  v_existing_rounding integer;
begin
  select id into v_invoice_id
  from purchase_invoices
  where company_id = v_company_id
    and invoice_number = 'PIN-2026-0016'
    and total_amount = 112565.26
  for update;

  if v_invoice_id is null then
    raise exception 'Expected purchase invoice PIN-2026-0016 was not found';
  end if;

  select id, journal_id into v_payment_id, v_journal_id
  from purchase_invoice_payments
  where company_id = v_company_id
    and purchase_invoice_id = v_invoice_id
    and amount = 112565.00
    and coalesce(rounding_off_amount, 0) = 0
  order by paid_at, created_at
  limit 1
  for update;

  if v_payment_id is null or v_journal_id is null then
    raise exception 'Expected unadjusted payment for PIN-2026-0016 was not found';
  end if;

  select count(*) into v_existing_rounding
  from ledger_entries
  where company_id = v_company_id
    and journal_id = v_journal_id
    and journal_line = 'Rounding Off';

  if v_existing_rounding > 0 then
    raise exception 'PIN-2026-0016 already has a Rounding Off journal line';
  end if;

  select id into v_rounding_account_id
  from account_heads
  where company_id = v_company_id
    and name = 'Rounding Off'
    and type = 'expense'::account_type
    and is_active = true;

  if v_rounding_account_id is null then
    raise exception 'The Rounding Off account is missing or inactive';
  end if;

  select id into v_vendor_entry_id
  from ledger_entries
  where company_id = v_company_id
    and journal_id = v_journal_id
    and journal_line = 'Vendor Payable'
    and entry_type = 'debit'::ledger_entry_type
    and amount = 112565.00
  for update;

  select id into v_bank_entry_id
  from ledger_entries
  where company_id = v_company_id
    and journal_id = v_journal_id
    and journal_line = 'Bank/Cash'
    and entry_type = 'credit'::ledger_entry_type
    and amount = 112565.00
  for update;

  if v_vendor_entry_id is null or v_bank_entry_id is null then
    raise exception 'Expected balanced payment journal for PIN-2026-0016 was not found';
  end if;

  update ledger_entries
  set amount = 112565.26
  where id = v_vendor_entry_id;

  insert into ledger_entries (
    company_id, account_head_id, entry_type, amount, is_accountable,
    source_type, source_id, payment_mode, reference_number, description,
    journal_id, journal_line, transaction_event_id, entry_date, created_by
  )
  select
    bank.company_id, v_rounding_account_id, 'credit'::ledger_entry_type, 0.26,
    bank.is_accountable, bank.source_type, v_payment_id, bank.payment_mode,
    bank.reference_number, bank.description, bank.journal_id, 'Rounding Off',
    bank.transaction_event_id, bank.entry_date, bank.created_by
  from ledger_entries bank
  where bank.id = v_bank_entry_id;

  update purchase_invoice_payments
  set rounding_off_amount = -0.26
  where id = v_payment_id
    and company_id = v_company_id;

  update purchase_invoices
  set status = 'paid'::purchase_invoice_status
  where id = v_invoice_id
    and company_id = v_company_id;
end;
$$;
