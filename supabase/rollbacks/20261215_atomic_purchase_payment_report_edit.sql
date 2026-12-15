-- Roll back the matching code first. The old code has a known rounding bug;
-- disable report payment edits until the corrected code can be redeployed.
drop function if exists edit_purchase_invoice_payment_atomic(uuid, uuid, uuid, jsonb);
