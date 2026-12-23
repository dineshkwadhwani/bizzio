alter type quotation_status add value if not exists 'invoiced';
alter type quotation_status add value if not exists 'cancelled';
alter type quotation_status add value if not exists 'on_hold';

create or replace function public.mark_quotation_invoiced_from_invoice()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.quotation_id is not null
    and (tg_op = 'INSERT' or old.quotation_id is distinct from new.quotation_id) then
    update quotations
    set status = 'invoiced'
    where id = new.quotation_id
      and company_id = new.company_id;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_mark_quotation_invoiced_from_invoice on invoices;
create trigger trg_mark_quotation_invoiced_from_invoice
  after insert or update of quotation_id on invoices
  for each row execute function public.mark_quotation_invoiced_from_invoice();
