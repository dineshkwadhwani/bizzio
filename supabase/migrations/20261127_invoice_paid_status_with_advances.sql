-- Count posted customer-advance applications when a receipt decides whether an
-- invoice is paid.
--
-- post_atomic_finance_operation ('invoice_receipt') set the invoice to 'paid' only
-- when the sum of receipts covered the invoice total, so an invoice settled partly
-- by an advance and partly by a receipt stayed 'sent'. The settled amount is now
-- receipts plus posted advance applications.
--
-- The deployed function has been rewritten by later migrations, so (like 20261106)
-- this edits its current definition instead of replacing it wholesale. It stops
-- with an error if the expected statement is not found, and does nothing if it was
-- already repaired. It also corrects invoices already left on 'sent' by this bug.
--
-- >>> RUN ORDER: any time; independent of the code deploy. Re-runnable. <<<

do $$
declare
  function_definition text;
  repaired_definition text;
begin
  select pg_get_functiondef(p.oid)
    into function_definition
  from pg_proc p
  where p.oid =
    'public.post_atomic_finance_operation(text,uuid,uuid,text,date,text,text,payment_mode,uuid,jsonb,jsonb,text,text,text)'::regprocedure;

  if function_definition is null then
    raise exception 'post_atomic_finance_operation function was not found';
  end if;

  repaired_definition := regexp_replace(
    function_definition,
    'select[[:space:]]+coalesce\(sum\(amount\),[[:space:]]*0\)[[:space:]]+into[[:space:]]+settled_amount[[:space:]]+from[[:space:]]+receipts[[:space:]]+where[[:space:]]+company_id[[:space:]]*=[[:space:]]*p_company_id[[:space:]]+and[[:space:]]+invoice_id[[:space:]]*=[[:space:]]*allocation_invoice\.id[[:space:]]*;',
    'select coalesce((select sum(r.amount) from receipts r where r.company_id = p_company_id and r.invoice_id = allocation_invoice.id), 0) + coalesce((select sum(caa.amount) from customer_advance_applications caa where caa.company_id = p_company_id and caa.invoice_id = allocation_invoice.id and caa.journal_id is not null), 0) into settled_amount;',
    1,
    0,
    'i'
  );

  if repaired_definition = function_definition then
    if position('customer_advance_applications caa' in function_definition) = 0 then
      raise exception 'The invoice settled-amount lookup was not found';
    end if;
  else
    execute repaired_definition;
  end if;
end;
$$;

-- Invoices already left on 'sent' although receipts plus posted advances cover the total.
update invoices i
set status = 'paid'
where i.status = 'sent'
  and coalesce((select sum(r.amount) from receipts r where r.company_id = i.company_id and r.invoice_id = i.id), 0)
    + coalesce((select sum(caa.amount) from customer_advance_applications caa where caa.company_id = i.company_id and caa.invoice_id = i.id and caa.journal_id is not null), 0)
    >= i.total_amount - 0.005;
