-- Align historical expense-claim journals with the actual payment date.
-- Claim date is the accrual/submission date; expense_payments.paid_at is the
-- settlement date and must be used for the bank/cash and reimbursement journals.
-- This is idempotent and only changes dates, not amounts or account postings.

update ledger_entries le
set entry_date = ep.paid_at::date
from expense_payments ep
where ep.company_id = le.company_id
  and le.journal_id in (ep.journal_id, ep.reimbursement_journal_id)
  and ep.paid_at is not null
  and le.entry_date is distinct from ep.paid_at::date;

update transaction_events te
set event_date = ep.paid_at::date
from expense_payments ep
where ep.company_id = te.company_id
  and ep.transaction_event_id = te.id
  and ep.paid_at is not null
  and te.event_date is distinct from ep.paid_at::date;
