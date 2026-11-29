-- Support module: bug and enhancement tickets raised by any signed-in user.
-- Submitters can see their own tickets; only the platform admin (superadmin)
-- can see every ticket and change its status. Available on every plan.
-- This migration adds new tables only; it does not touch any existing data.

create table if not exists support_tickets (
  id uuid primary key default gen_random_uuid(),
  ticket_number bigint generated always as identity,
  company_id uuid references companies(id) on delete set null,
  created_by uuid not null references users(id) on delete cascade,
  ticket_type text not null check (ticket_type in ('bug', 'enhancement')),
  title text not null check (char_length(btrim(title)) between 3 and 200),
  description text not null check (char_length(btrim(description)) between 5 and 5000),
  status text not null default 'open'
    check (status in ('open', 'triaged', 'in_progress', 'resolved', 'closed', 'reopened', 'wont_fix')),
  status_note text,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists idx_support_tickets_number on support_tickets(ticket_number);
create index if not exists idx_support_tickets_created_by on support_tickets(created_by, created_at desc);
create index if not exists idx_support_tickets_status on support_tickets(status, created_at desc);
create index if not exists idx_support_tickets_company on support_tickets(company_id);

create table if not exists support_ticket_history (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references support_tickets(id) on delete cascade,
  from_status text,
  to_status text not null,
  note text,
  changed_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists idx_support_ticket_history_ticket on support_ticket_history(ticket_id, created_at);

-- Default lifecycle:
--   open -> triaged -> in_progress -> resolved -> closed
--   resolved/closed -> reopened -> triaged / in_progress
--   any pre-resolution state -> wont_fix (can be reopened)
create or replace function support_ticket_transition_allowed(from_status text, to_status text)
returns boolean
language sql
immutable
as $$
  select case from_status
    when 'open' then to_status in ('triaged', 'wont_fix')
    when 'triaged' then to_status in ('in_progress', 'wont_fix')
    when 'in_progress' then to_status in ('resolved', 'triaged', 'wont_fix')
    when 'resolved' then to_status in ('closed', 'reopened')
    when 'closed' then to_status = 'reopened'
    when 'reopened' then to_status in ('triaged', 'in_progress', 'wont_fix')
    when 'wont_fix' then to_status = 'reopened'
    else false
  end;
$$;

create or replace function support_tickets_before_write()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'INSERT' then
    new.status := 'open';
    new.status_note := null;
    new.resolved_at := null;
    new.created_at := now();
    new.updated_at := now();
    return new;
  end if;

  if new.ticket_number is distinct from old.ticket_number
    or new.created_by is distinct from old.created_by
    or new.company_id is distinct from old.company_id
    or new.ticket_type is distinct from old.ticket_type
    or new.title is distinct from old.title
    or new.description is distinct from old.description
    or new.created_at is distinct from old.created_at then
    raise exception 'Only the ticket status can be changed.';
  end if;

  if new.status is distinct from old.status then
    if not support_ticket_transition_allowed(old.status, new.status) then
      raise exception 'A ticket cannot move from % to %.', old.status, new.status;
    end if;
    new.resolved_at := case when new.status = 'resolved' then now() else null end;
  else
    new.status_note := old.status_note;
    new.resolved_at := old.resolved_at;
  end if;

  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_support_tickets_before_write on support_tickets;
create trigger trg_support_tickets_before_write
  before insert or update on support_tickets
  for each row execute function support_tickets_before_write();

-- History rows are written only by this trigger (security definer), never by clients.
create or replace function support_tickets_record_history()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    insert into support_ticket_history (ticket_id, from_status, to_status, changed_by)
    values (new.id, null, new.status, auth.uid());
  elsif new.status is distinct from old.status then
    insert into support_ticket_history (ticket_id, from_status, to_status, note, changed_by)
    values (new.id, old.status, new.status, new.status_note, auth.uid());
  end if;
  return new;
end;
$$;

drop trigger if exists trg_support_tickets_history on support_tickets;
create trigger trg_support_tickets_history
  after insert or update on support_tickets
  for each row execute function support_tickets_record_history();

alter table support_tickets enable row level security;
alter table support_ticket_history enable row level security;

drop policy if exists support_tickets_select on support_tickets;
create policy support_tickets_select on support_tickets
  for select using (auth_role() = 'superadmin' or created_by = auth.uid());

drop policy if exists support_tickets_insert on support_tickets;
create policy support_tickets_insert on support_tickets
  for insert with check (
    created_by = auth.uid()
    and company_id is not distinct from auth_company_id()
  );

drop policy if exists support_tickets_update on support_tickets;
create policy support_tickets_update on support_tickets
  for update using (auth_role() = 'superadmin') with check (auth_role() = 'superadmin');

drop policy if exists support_ticket_history_select on support_ticket_history;
create policy support_ticket_history_select on support_ticket_history
  for select using (
    auth_role() = 'superadmin'
    or exists (
      select 1 from support_tickets t
      where t.id = support_ticket_history.ticket_id and t.created_by = auth.uid()
    )
  );
