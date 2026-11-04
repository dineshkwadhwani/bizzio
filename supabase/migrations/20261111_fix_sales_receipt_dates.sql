-- Keep sales invoice recognition and customer payment settlement on their own
-- dates. Invoice journals remain dated invoices.invoice_date; receipt journals
-- use receipts.received_at. This is idempotent and changes dates only.

update ledger_entries le
set entry_date = r.received_at::date
from receipts r
where r.company_id = le.company_id
  and r.journal_id = le.journal_id
  and le.source_type = 'invoice_receipt'::ledger_source_type
  and r.received_at is not null
  and le.entry_date is distinct from r.received_at::date;

update transaction_events te
set event_date = r.received_at::date
from receipts r
join ledger_entries receipt_entry
  on receipt_entry.company_id = r.company_id
 and receipt_entry.journal_id = r.journal_id
 and receipt_entry.source_type = 'invoice_receipt'::ledger_source_type
where r.company_id = te.company_id
  and receipt_entry.transaction_event_id = te.id
  and te.event_type = 'invoice_receipt'
  and r.received_at is not null
  and te.event_date is distinct from r.received_at::date;
