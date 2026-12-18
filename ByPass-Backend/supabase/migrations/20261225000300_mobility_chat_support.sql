-- Mobility module, part 3: trip chat and support tickets. Design: docs/mobility-design.md.
-- Rollback: database/rollbacks/20261225000300_mobility_chat_support.down.sql

create type mobility.thread_kind as enum ('request', 'scheduled_ride', 'org_trip');
create type mobility.participant_role as enum ('pilot', 'passenger', 'driver', 'sender');
create type mobility.message_kind as enum ('text', 'quick_reply', 'location', 'voice');
create type mobility.ticket_status as enum ('open', 'answered', 'closed');

-- Chat --------------------------------------------------------------------------------------------------
create table mobility.chat_threads (
  id bigint generated always as identity primary key,
  kind mobility.thread_kind not null,
  ref_id bigint not null,
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (kind, ref_id)
);

-- account_id is the auth user id. Org drivers and org passengers take part with their login, without a
-- mobility account, so there is no foreign key to mobility.accounts.
create table mobility.chat_participants (
  thread_id bigint not null references mobility.chat_threads (id) on delete cascade,
  account_id uuid not null references auth.users (id) on delete cascade,
  role mobility.participant_role not null,
  display_name text not null,
  last_read_at timestamptz,
  joined_at timestamptz not null default now(),
  primary key (thread_id, account_id)
);
create index chat_participants_account on mobility.chat_participants (account_id);

create table mobility.trip_messages (
  id bigint generated always as identity primary key,
  thread_id bigint not null references mobility.chat_threads (id) on delete cascade,
  sender_id uuid not null references auth.users (id),
  kind mobility.message_kind not null,
  body text check (body is null or length(body) <= 1000),
  point extensions.geography(Point, 4326),
  voice_path text,
  voice_seconds smallint check (voice_seconds is null or voice_seconds between 1 and 60),
  created_at timestamptz not null default now(),
  check (case kind
    when 'text' then body is not null
    when 'quick_reply' then body is not null
    when 'location' then point is not null
    when 'voice' then voice_path is not null and voice_seconds is not null
  end)
);
create index trip_messages_thread on mobility.trip_messages (thread_id, id desc);

create function mobility.is_participant(p_thread_id bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from mobility.chat_participants p
    where p.thread_id = p_thread_id and p.account_id = (select auth.uid())
  );
$$;

-- Support -----------------------------------------------------------------------------------------------
create table mobility.support_tickets (
  id bigint generated always as identity primary key,
  account_id uuid not null references mobility.accounts (id),
  request_id bigint references mobility.ride_requests (id),
  booking_id bigint references mobility.ride_bookings (id),
  category text not null check (length(category) between 1 and 40),
  subject text not null check (length(subject) between 1 and 120),
  status mobility.ticket_status not null default 'open',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index support_tickets_account on mobility.support_tickets (account_id, created_at desc);
create index support_tickets_open on mobility.support_tickets (created_at) where status <> 'closed';
create trigger support_tickets_touch before update on mobility.support_tickets
  for each row execute function mobility.touch_updated_at();

create table mobility.support_messages (
  id bigint generated always as identity primary key,
  ticket_id bigint not null references mobility.support_tickets (id) on delete cascade,
  author_id uuid,
  from_admin boolean not null default false,
  body text not null check (length(body) between 1 and 4000),
  created_at timestamptz not null default now()
);
create index support_messages_ticket on mobility.support_messages (ticket_id, id);

-- Row level security ------------------------------------------------------------------------------------
alter table mobility.chat_threads enable row level security;
alter table mobility.chat_participants enable row level security;
alter table mobility.trip_messages enable row level security;
alter table mobility.support_tickets enable row level security;
alter table mobility.support_messages enable row level security;

create policy chat_threads_participant on mobility.chat_threads for select to authenticated
  using (mobility.is_participant(id) or mobility.is_admin());
create policy chat_participants_participant on mobility.chat_participants for select to authenticated
  using (mobility.is_participant(thread_id) or mobility.is_admin());
create policy trip_messages_participant on mobility.trip_messages for select to authenticated
  using (mobility.is_participant(thread_id) or mobility.is_admin());
create policy support_tickets_own on mobility.support_tickets for select to authenticated
  using (account_id = (select auth.uid()) or mobility.is_admin());
create policy support_messages_own on mobility.support_messages for select to authenticated
  using (exists (select 1 from mobility.support_tickets t where t.id = ticket_id and t.account_id = (select auth.uid()))
    or mobility.is_admin());

grant select on mobility.chat_threads, mobility.chat_participants, mobility.trip_messages,
  mobility.support_tickets, mobility.support_messages to authenticated;

-- See part 1: revoke everything, grant back only what is meant to be callable.
revoke all on all functions in schema mobility from public, anon, authenticated;
revoke all on all tables in schema mobility from public, anon;
grant all on all tables in schema mobility to service_role;
grant all on all sequences in schema mobility to service_role;
grant execute on all functions in schema mobility to service_role;
grant execute on function mobility.is_admin(), mobility.is_trusted(), mobility.has_role(mobility.mobility_role),
  mobility.is_request_party(bigint), mobility.is_ride_party(bigint), mobility.shares_trip_with(uuid),
  mobility.can_track_pilot(uuid), mobility.can_see_track(bigint, bigint), mobility.is_participant(bigint)
  to authenticated;
