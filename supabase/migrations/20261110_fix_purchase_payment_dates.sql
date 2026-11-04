-- Keep purchase-invoice recognition and payment settlement on their own dates.
-- The invoice journal remains dated invoice_date. Only the payment journal
-- and its payment event are aligned to purchase_invoice_payments.paid_at.
-- This is idempotent and changes dates only.

comment on column purchase_invoice_payments.paid_at is
  'Date the vendor payment was recorded/settled; used for the bank or cash journal.';

update ledger_entries le
set entry_date = pip.paid_at
from purchase_invoice_payments pip
where pip.company_id = le.company_id
  and pip.journal_id = le.journal_id
  and le.source_type = 'purchase_invoice_payment'::ledger_source_type
  and pip.paid_at is not null
  and le.entry_date is distinct from pip.paid_at;

update transaction_events te
set event_date = pip.paid_at
from purchase_invoice_payments pip
where pip.company_id = te.company_id
  and pip.transaction_event_id = te.id
  and te.event_type = 'purchase_invoice_payment'
  and pip.paid_at is not null
  and te.event_date is distinct from pip.paid_at;
