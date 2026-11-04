-- Repair the deployed invoice-advance function after the reservation query
-- conflicted with its local variable named amount.

do $$
declare
  function_definition text;
  repaired_definition text;
begin
  select pg_get_functiondef(p.oid)
    into function_definition
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.proname = 'record_invoice_advance_payment_atomic'
    and p.pronargs = 8
  limit 1;

  if function_definition is null then
    raise exception 'record_invoice_advance_payment_atomic was not found; apply 20261112 first';
  end if;

  -- pg_get_functiondef may normalize whitespace differently between
  -- environments, so repair the ambiguous expression independently.
  repaired_definition := regexp_replace(
    function_definition,
    'sum[[:space:]]*\([[:space:]]*amount[[:space:]]*\)',
    'sum(caa.amount)',
    'gi'
  );
  if position('from customer_advance_applications caa' in repaired_definition) = 0 then
    repaired_definition := replace(
      repaired_definition,
      'from customer_advance_applications',
      'from customer_advance_applications caa'
    );
  end if;
  if position('caa.company_id = p_company_id' in repaired_definition) = 0 then
    repaired_definition := replace(repaired_definition, 'where company_id = p_company_id', 'where caa.company_id = p_company_id');
  end if;
  if position('caa.invoice_id = p_invoice_id' in repaired_definition) = 0 then
    repaired_definition := replace(repaired_definition, 'and invoice_id = p_invoice_id', 'and caa.invoice_id = p_invoice_id');
  end if;

  if repaired_definition = function_definition then
    if position('sum(amount)' in function_definition) = 0
       and position('sum(caa.amount)' in function_definition) = 0 then
      raise notice 'The deployed definition did not match the legacy repair pattern; 20261114 will recreate the function explicitly.';
    end if;
    return;
  end if;

  execute repaired_definition;
end;
$$;
