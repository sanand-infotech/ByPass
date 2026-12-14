-- Dispatch rules, trip change history, passenger defaults, funding-source rules
-- and rate card, no-show / billed markers on trips.
--
-- Everything here is additive: new tables and nullable / defaulted columns.
-- The portal (Vercel) owns the logic that reads and writes them; the database
-- only stores the data and enforces tenant isolation with RLS.

begin;

-- ---------------------------------------------------------------------------
-- 1. Per-org dispatch settings (scheduling rules + default rates)
-- ---------------------------------------------------------------------------
create table if not exists public.dispatch_settings (
  org_id                        bigint primary key references public.org (id) on delete cascade,
  -- A pickup more than this many minutes after its time counts as late.
  late_after_minutes            integer not null default 15,
  -- How the pickup time is suggested from the appointment time.
  pickup_calc                   text not null default 'fixed',
  -- 'fixed': pickup = appointment - pickup_lead_minutes.
  -- 'distance': pickup = appointment - (pickup_lead_minutes + travel time at average_speed_mph).
  pickup_lead_minutes           integer not null default 30,
  average_speed_mph             numeric(6, 2) not null default 25,
  -- Return pickup suggested this many minutes after the appointment.
  return_after_minutes          integer not null default 60,
  -- "Activate will call": pickup = now + this many minutes.
  will_call_offset_minutes      integer not null default 15,
  -- A no-show on the outbound leg cancels the return leg too.
  auto_cancel_return_on_no_show boolean not null default true,
  -- Org rate card: used when neither the trip nor its funding source has rates.
  default_base_rate             numeric(10, 2) not null default 0,
  default_per_mile_rate         numeric(10, 2) not null default 0,
  updated_at                    timestamptz not null default now(),
  updated_by                    bigint null references public.users (id) on delete set null,
  constraint dispatch_settings_pickup_calc_check check (pickup_calc in ('fixed', 'distance')),
  constraint dispatch_settings_minutes_check check (
    late_after_minutes between 0 and 240
    and pickup_lead_minutes between 0 and 600
    and return_after_minutes between 0 and 1440
    and will_call_offset_minutes between 0 and 240
  ),
  constraint dispatch_settings_speed_check check (average_speed_mph > 0 and average_speed_mph <= 120),
  constraint dispatch_settings_rates_check check (default_base_rate >= 0 and default_per_mile_rate >= 0)
);

comment on table public.dispatch_settings is
  'Scheduling rules and default rates per org. No row = the defaults above.';

alter table public.dispatch_settings enable row level security;

drop policy if exists dispatch_settings_select on public.dispatch_settings;
create policy dispatch_settings_select on public.dispatch_settings for select to authenticated
  using (public.rls_is_org_staff(org_id));
drop policy if exists dispatch_settings_insert on public.dispatch_settings;
create policy dispatch_settings_insert on public.dispatch_settings for insert to authenticated
  with check (public.rls_is_org_staff(org_id));
drop policy if exists dispatch_settings_update on public.dispatch_settings;
create policy dispatch_settings_update on public.dispatch_settings for update to authenticated
  using (public.rls_is_org_staff(org_id)) with check (public.rls_is_org_staff(org_id));

grant select, insert, update on public.dispatch_settings to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Trip change history
-- ---------------------------------------------------------------------------
create table if not exists public.trip_events (
  id            bigserial primary key,
  org_id        bigint not null references public.org (id) on delete cascade,
  trip_id       bigint not null references public.trips (id) on delete cascade,
  at            timestamptz not null default now(),
  actor_user_id bigint null references public.users (id) on delete set null,
  -- Name at the time, so the history still reads well if the user is removed.
  actor_name    text null,
  source        text not null default 'portal',
  action        text not null,
  -- [{ "field": "trip_time_only", "from": "09:00:00", "to": "09:30:00" }, ...]
  changes       jsonb not null default '[]'::jsonb,
  note          text null,
  constraint trip_events_source_check check (source in ('portal', 'api', 'import')),
  constraint trip_events_action_check check (action in (
    'created', 'updated', 'assigned', 'unassigned', 'status', 'cancelled',
    'uncancelled', 'no_show', 'will_call_activated', 'billed', 'unbilled'
  ))
);

comment on table public.trip_events is
  'Who changed what on a trip, and when: written by the portal and its REST API.';

create index if not exists trip_events_trip_idx on public.trip_events (trip_id, at desc);
create index if not exists trip_events_org_idx on public.trip_events (org_id, at desc);

alter table public.trip_events enable row level security;

drop policy if exists trip_events_select on public.trip_events;
create policy trip_events_select on public.trip_events for select to authenticated
  using (public.rls_is_org_staff(org_id));
-- Staff record any change; a driver (through the API) only on a trip that is theirs.
drop policy if exists trip_events_insert on public.trip_events;
create policy trip_events_insert on public.trip_events for insert to authenticated
  with check (
    public.rls_is_org_staff(org_id)
    or exists (
      select 1 from public.trips t
      where t.id = trip_id and t.org_id = trip_events.org_id
        and t.driver_id = any(public.current_user_driver_ids())
    )
  );

grant select, insert on public.trip_events to authenticated;
grant usage, select on sequence public.trip_events_id_seq to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Passenger defaults (prefill new trips)
-- ---------------------------------------------------------------------------
alter table public.passengers
  add column if not exists default_space_type text null,
  add column if not exists default_funding_source_id bigint null references public.funding_sources (id) on delete set null,
  add column if not exists preferred_driver_id bigint null references public.drivers (id) on delete set null,
  add column if not exists home_phone text null,
  add column if not exists language text null;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'passengers_default_space_type_check') then
    alter table public.passengers
      add constraint passengers_default_space_type_check
      check (default_space_type is null or default_space_type in ('amb', 'wch', 'str', 'brk'));
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 4. Funding-source rules and rate card
-- ---------------------------------------------------------------------------
alter table public.funding_sources
  add column if not exists requires_authorization boolean not null default false,
  add column if not exists base_rate numeric(10, 2) null,
  add column if not exists per_mile_rate numeric(10, 2) null,
  add column if not exists copay numeric(10, 2) null,
  add column if not exists lock_charges_after_billed boolean not null default false;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'funding_sources_rates_check') then
    alter table public.funding_sources
      add constraint funding_sources_rates_check
      check (coalesce(base_rate, 0) >= 0 and coalesce(per_mile_rate, 0) >= 0 and coalesce(copay, 0) >= 0);
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 5. Trip markers: no-show and billed
-- ---------------------------------------------------------------------------
-- A no-show stays trip_status = 'cancelled' (the apps already know that status);
-- no_show_at says why. billed_at is set when the trip goes on an invoice.
alter table public.trips
  add column if not exists no_show_at timestamptz null,
  add column if not exists billed_at timestamptz null;

create index if not exists trips_billed_idx on public.trips (org_id, billed_at) where billed_at is not null;

commit;
