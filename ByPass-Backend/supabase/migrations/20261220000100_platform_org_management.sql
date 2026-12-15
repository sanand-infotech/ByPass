-- ByPass root console: run organisations, bill them and answer their tickets.
--
-- 1. org.status: 'active', 'disabled' (nobody in the organisation can sign in) or 'deleted'
--    (soft delete: hidden in the console, sign-in blocked, data kept so it can be restored).
--    The portal API blocks the organisation's users; Supabase Auth bans their accounts too.
-- 2. platform_purge_org(): erases a soft-deleted organisation and all of its rows. Service role
--    only. Returns the auth user ids so the caller can remove those sign-ins.
-- 3. org_billing_plans / org_invoices: what Sanand charges each organisation (monthly fee,
--    per-trip fee, GST) and the monthly invoices made from it. Service role only.
-- 4. platform_tickets / platform_ticket_messages: an organisation's staff ask the ByPass team
--    for help from the portal; the root console answers.
-- 5. platform_audit_log: who in the root console did what. Kept after an organisation is erased.
-- 6. guard_support_ticket_update() lets the service role answer, close and reopen driver tickets.

begin;

-- ------------------------------------------------------------------ 1. organisation status

alter table public.org
  add column if not exists status text not null default 'active',
  add column if not exists status_reason text null,
  add column if not exists status_changed_at timestamptz null,
  add column if not exists deleted_at timestamptz null;

alter table public.org drop constraint if exists org_status_check;
alter table public.org add constraint org_status_check check (status in ('active', 'disabled', 'deleted'));

comment on column public.org.status is
  'active | disabled (sign-in blocked) | deleted (soft delete, restorable). Set from the ByPass root console.';

-- Organisation owners may update their own org row (RLS org_update), so the columns only ByPass
-- sets are guarded: a disabled organisation can't switch itself back on. Direct database sessions
-- (no JWT, e.g. migrations) and the service role are let through.
create or replace function public.guard_org_platform_columns()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text := coalesce(auth.role(), '');
begin
  if v_role in ('', 'service_role') then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.status := 'active';
    new.status_reason := null;
    new.status_changed_at := null;
    new.deleted_at := null;
    new.service_model := 'portal_only';
    return new;
  end if;
  if new.status is distinct from old.status
     or new.status_reason is distinct from old.status_reason
     or new.status_changed_at is distinct from old.status_changed_at
     or new.deleted_at is distinct from old.deleted_at
     or new.service_model is distinct from old.service_model then
    raise exception 'Only the ByPass team can change an organisation''s status or service model'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists org_platform_columns_guard on public.org;
create trigger org_platform_columns_guard
  before insert or update on public.org
  for each row execute function public.guard_org_platform_columns();

-- ------------------------------------------------------------------ 5. audit log

create table if not exists public.platform_audit_log (
  id            bigint generated always as identity primary key,
  created_at    timestamptz not null default now(),
  actor_user_id uuid null,
  actor_email   text null,
  -- No foreign key: entries must outlive an erased organisation.
  org_id        bigint null,
  action        text not null,
  details       jsonb not null default '{}'::jsonb
);

create index if not exists platform_audit_log_org_idx on public.platform_audit_log (org_id, created_at desc);
alter table public.platform_audit_log enable row level security;
revoke all on public.platform_audit_log from anon, authenticated;

-- ------------------------------------------------------------------ 3. billing

create table if not exists public.org_billing_plans (
  org_id          bigint primary key references public.org (id) on delete cascade,
  currency        text not null default 'INR',
  monthly_fee     numeric(12, 2) not null default 0 check (monthly_fee >= 0),
  per_trip_fee    numeric(12, 2) not null default 0 check (per_trip_fee >= 0),
  included_trips  integer not null default 0 check (included_trips >= 0),
  tax_percent     numeric(5, 2) not null default 18 check (tax_percent >= 0 and tax_percent <= 100),
  payment_terms_days integer not null default 15 check (payment_terms_days between 0 and 120),
  billing_email   text null,
  gstin           text null,
  billing_address text null,
  notes           text null,
  updated_at      timestamptz not null default now(),
  updated_by      uuid null
);

create table if not exists public.org_invoices (
  id                bigint generated always as identity primary key,
  created_at        timestamptz not null default now(),
  org_id            bigint not null references public.org (id) on delete cascade,
  invoice_number    text not null unique,
  period_start      date not null,
  period_end        date not null,
  currency          text not null default 'INR',
  trip_count        integer not null default 0,
  included_trips    integer not null default 0,
  billable_trips    integer not null default 0,
  monthly_fee       numeric(12, 2) not null default 0,
  per_trip_fee      numeric(12, 2) not null default 0,
  trip_amount       numeric(12, 2) not null default 0,
  subtotal          numeric(12, 2) not null default 0,
  tax_percent       numeric(5, 2) not null default 0,
  tax_amount        numeric(12, 2) not null default 0,
  total             numeric(12, 2) not null default 0,
  status            text not null default 'issued' check (status in ('issued', 'paid', 'void')),
  due_date          date null,
  paid_at           timestamptz null,
  payment_reference text null,
  notes             text null,
  -- Copied from the plan when the invoice is made, so later plan edits don't change it.
  bill_to           jsonb not null default '{}'::jsonb,
  created_by        uuid null,
  constraint org_invoices_period_check check (period_end >= period_start)
);

-- One live invoice per organisation and period; a void one can be replaced.
create unique index if not exists org_invoices_one_per_period
  on public.org_invoices (org_id, period_start, period_end) where status <> 'void';
create index if not exists org_invoices_period_idx on public.org_invoices (period_start desc, org_id);

alter table public.org_billing_plans enable row level security;
alter table public.org_invoices enable row level security;
revoke all on public.org_billing_plans from anon, authenticated;
revoke all on public.org_invoices from anon, authenticated;

-- ------------------------------------------------------------------ 4. tickets to the ByPass team

create table if not exists public.platform_tickets (
  id               bigint generated always as identity primary key,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  last_message_at  timestamptz not null default now(),
  org_id           bigint not null references public.org (id) on delete cascade,
  created_by       uuid null default auth.uid(),
  created_by_name  text null,
  created_by_email text null,
  category         text not null default 'other'
                   check (category in ('billing', 'account', 'technical', 'feature', 'other')),
  subject          text not null check (length(btrim(subject)) between 1 and 120),
  -- open: waiting for ByPass; answered: ByPass replied; replied: the organisation answered back.
  status           text not null default 'open' check (status in ('open', 'answered', 'replied', 'closed')),
  closed_at        timestamptz null,
  closed_by        text null check (closed_by is null or closed_by in ('org', 'platform'))
);

create table if not exists public.platform_ticket_messages (
  id          bigint generated always as identity primary key,
  created_at  timestamptz not null default now(),
  ticket_id   bigint not null references public.platform_tickets (id) on delete cascade,
  author      text not null check (author in ('org', 'platform')),
  author_uuid uuid null default auth.uid(),
  author_name text null,
  body        text not null check (length(btrim(body)) between 1 and 4000)
);

create index if not exists platform_tickets_org_idx on public.platform_tickets (org_id, last_message_at desc);
create index if not exists platform_tickets_status_idx on public.platform_tickets (status, last_message_at desc);
create index if not exists platform_ticket_messages_ticket_idx on public.platform_ticket_messages (ticket_id, created_at);

-- A new message moves the ticket on and bumps its times.
create or replace function public.platform_ticket_message_touch()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.platform_tickets t
     set last_message_at = new.created_at,
         updated_at      = now(),
         status = case
                    when t.status = 'closed' then t.status
                    when new.author = 'platform' then 'answered'
                    when t.status = 'answered' then 'replied'
                    else t.status
                  end
   where t.id = new.ticket_id;
  return new;
end;
$$;

drop trigger if exists platform_ticket_messages_touch on public.platform_ticket_messages;
create trigger platform_ticket_messages_touch
  after insert on public.platform_ticket_messages
  for each row execute function public.platform_ticket_message_touch();

alter table public.platform_tickets enable row level security;
alter table public.platform_ticket_messages enable row level security;
revoke all on public.platform_tickets from anon;
revoke all on public.platform_ticket_messages from anon;
revoke all on public.platform_tickets from authenticated;
revoke all on public.platform_ticket_messages from authenticated;
grant select, insert on public.platform_tickets to authenticated;
-- Staff can only close their own organisation's ticket; everything else is the console's.
grant update (status, closed_at, closed_by, updated_at) on public.platform_tickets to authenticated;
grant select, insert on public.platform_ticket_messages to authenticated;

-- Portal staff (desktop users) of an organisation see and raise only that organisation's tickets.
drop policy if exists platform_tickets_org_select on public.platform_tickets;
create policy platform_tickets_org_select on public.platform_tickets for select to authenticated
  using (org_id = public.current_desktop_org_id());

drop policy if exists platform_tickets_org_insert on public.platform_tickets;
create policy platform_tickets_org_insert on public.platform_tickets for insert to authenticated
  with check (
    org_id = public.current_desktop_org_id()
    and created_by = auth.uid()
    and status = 'open'
    and closed_at is null
    and closed_by is null
  );

drop policy if exists platform_tickets_org_close on public.platform_tickets;
create policy platform_tickets_org_close on public.platform_tickets for update to authenticated
  using (org_id = public.current_desktop_org_id() and status <> 'closed')
  with check (org_id = public.current_desktop_org_id() and status = 'closed' and closed_by = 'org');

drop policy if exists platform_ticket_messages_org_select on public.platform_ticket_messages;
create policy platform_ticket_messages_org_select on public.platform_ticket_messages for select to authenticated
  using (exists (
    select 1 from public.platform_tickets t
     where t.id = platform_ticket_messages.ticket_id and t.org_id = public.current_desktop_org_id()
  ));

drop policy if exists platform_ticket_messages_org_insert on public.platform_ticket_messages;
create policy platform_ticket_messages_org_insert on public.platform_ticket_messages for insert to authenticated
  with check (
    author = 'org'
    and author_uuid = auth.uid()
    and exists (
      select 1 from public.platform_tickets t
       where t.id = platform_ticket_messages.ticket_id
         and t.org_id = public.current_desktop_org_id()
         and t.status <> 'closed'
    )
  );

-- ------------------------------------------------------------------ 2. permanent erase

create or replace function public.platform_purge_org(p_org_id bigint)
returns uuid[]
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status   text;
  v_uuids    uuid[];
  v_tables   text[];
  v_left     text[];
  v_progress boolean;
  v_table    text;
  v_count    bigint;
begin
  select status into v_status from public.org where id = p_org_id for update;
  if not found then
    raise exception 'Organisation % not found', p_org_id using errcode = 'P0002';
  end if;
  if v_status <> 'deleted' then
    raise exception 'Delete organisation % first; only a deleted organisation can be erased', p_org_id
      using errcode = '55000';
  end if;

  -- Sign-ins to remove afterwards. Platform admins are never removed this way.
  select coalesce(array_agg(distinct u.uuid), '{}')
    into v_uuids
    from public.users u
   where u.org_id = p_org_id
     and u.uuid is not null
     and not exists (select 1 from public.platform_admins pa where pa.user_id = u.uuid);

  select coalesce(array_agg(c.table_name::text order by c.table_name), '{}')
    into v_tables
    from information_schema.columns c
    join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name
   where c.table_schema = 'public'
     and c.column_name = 'org_id'
     and t.table_type = 'BASE TABLE'
     and c.table_name not in ('platform_audit_log');

  -- Tables reference each other (trips -> drivers, events -> trips, ...). Delete what can go,
  -- retry the rest, and stop with an error if a round removes nothing (everything rolls back).
  for v_round in 1..40 loop
    v_left := '{}';
    v_progress := false;
    foreach v_table in array v_tables loop
      begin
        execute format('delete from public.%I where org_id = $1', v_table) using p_org_id;
        get diagnostics v_count = row_count;
        if v_count > 0 then v_progress := true; end if;
      exception when foreign_key_violation then
        v_left := v_left || v_table;
      end;
    end loop;
    v_tables := v_left;
    exit when cardinality(v_tables) = 0;
    if not v_progress then
      raise exception 'Could not erase organisation %: rows in % are still referenced', p_org_id, v_tables
        using errcode = '23503';
    end if;
  end loop;

  if cardinality(v_tables) > 0 then
    raise exception 'Could not erase organisation %: % still hold rows', p_org_id, v_tables using errcode = '23503';
  end if;

  delete from public.org where id = p_org_id;
  return v_uuids;
end;
$$;

revoke all on function public.platform_purge_org(bigint) from public, anon, authenticated;
grant execute on function public.platform_purge_org(bigint) to service_role;

-- ------------------------------------------------------------------ 6. driver tickets from the console

-- The guard on support_tickets lets office staff change anything and drivers only reply or close.
-- The console works through the service role, which has no desktop org, so it was treated as a
-- driver: its replies (the message trigger sets 'answered') and reopens were refused.
CREATE OR REPLACE FUNCTION public.guard_support_ticket_update()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  new.updated_at := now();
  -- The ByPass root console (portal server, service role) answers, closes and reopens like the office.
  if coalesce(auth.role(), '') = 'service_role' then
    if new.status = 'closed' and old.status <> 'closed' then
      new.closed_at := coalesce(new.closed_at, now());
      new.closed_by := coalesce(new.closed_by, 'office');
    end if;
    return new;
  end if;
  -- Office staff of the ticket's org may change anything.
  if public.current_desktop_org_id() is not distinct from new.org_id
     and public.current_desktop_org_id() is not null then
    if new.status = 'closed' and old.status <> 'closed' then
      new.closed_at := coalesce(new.closed_at, now());
      new.closed_by := coalesce(new.closed_by, 'office');
    end if;
    return new;
  end if;
  -- Drivers (and the message trigger) may only move the status.
  if old.status = 'closed' then
    raise exception 'This ticket is closed' using errcode = '42501';
  end if;
  if new.status not in ('replied', 'closed')
     or new.org_id is distinct from old.org_id
     or new.driver_id is distinct from old.driver_id
     or new.category is distinct from old.category
     or new.subject is distinct from old.subject
     or new.description is distinct from old.description
     or new.trip_id is distinct from old.trip_id
     or new.passenger_id is distinct from old.passenger_id
     or new.details is distinct from old.details
     or new.resolution_note is distinct from old.resolution_note then
    raise exception 'Drivers can only mark a ticket replied or closed' using errcode = '42501';
  end if;
  if new.status = 'closed' then
    new.closed_at := now();
    new.closed_by := 'driver';
  end if;
  return new;
end;
$function$;

commit;
