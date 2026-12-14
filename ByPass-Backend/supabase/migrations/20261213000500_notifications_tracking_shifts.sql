-- Passenger tracking links ("Where's my ride"), notification templates, levels
-- of service (load / unload minutes), weekly driver shift templates and the
-- identifiers an EDI 837 claim file needs.
--
-- Additive only. The portal (Vercel) creates links, renders templates and
-- builds claim files; the database stores the data and enforces RLS. The one
-- function here, trip_tracking(), is a narrow read so a passenger holding a
-- link can see their ride without an account: the portal has no service key.

begin;

-- ---------------------------------------------------------------------------
-- 1. Tracking links
-- ---------------------------------------------------------------------------
create table if not exists public.trip_tracking_links (
  id          bigserial primary key,
  org_id      bigint not null references public.org (id) on delete cascade,
  trip_id     bigint not null references public.trips (id) on delete cascade,
  token       text not null unique,
  created_at  timestamptz not null default now(),
  created_by  bigint null references public.users (id) on delete set null,
  expires_at  timestamptz not null,
  revoked_at  timestamptz null,
  constraint trip_tracking_links_token_check check (length(token) >= 24)
);

create index if not exists trip_tracking_links_trip_idx on public.trip_tracking_links (trip_id);

alter table public.trip_tracking_links enable row level security;

drop policy if exists trip_tracking_links_staff on public.trip_tracking_links;
create policy trip_tracking_links_staff on public.trip_tracking_links for all to authenticated
  using (public.rls_is_org_staff(org_id)) with check (public.rls_is_org_staff(org_id));

grant select, insert, update on public.trip_tracking_links to authenticated;
grant usage, select on sequence public.trip_tracking_links_id_seq to authenticated;

-- What a link holder may see: no passenger name, phone or street address. The
-- driver's position only while the ride is under way.
create or replace function public.trip_tracking(p_token text)
returns table (
  org_name            text,
  trip_number         text,
  trip_status         text,
  trip_type           text,
  appt_completed      boolean,
  trip_date           date,
  pickup_time         time,
  appointment_time    time,
  return_pickup_time  time,
  pickup_city         text,
  dropoff_city        text,
  driver_first_name   text,
  vehicle_name        text,
  vehicle_plate       text,
  driver_location     text,
  link_expires_at     timestamptz
)
language sql stable security definer set search_path = public as $$
  select
    o.org_name::text,
    t.trip_number,
    t.trip_status::text,
    t.trip_type::text,
    coalesce(t.appt_completed, false),
    coalesce(t.trip_date, t.appointment_date),
    t.trip_time_only,
    t.appointment_time_only,
    t.return_trip_time_only,
    nullif(t.pick_up_address ->> 'city', ''),
    nullif(t.drop_off_address ->> 'city', ''),
    split_part(coalesce(u.name, ''), ' ', 1),
    v.name,
    v.license_plate,
    case when t.trip_status::text in ('started', 'pickedUp', 'dropping') then d.last_location end,
    l.expires_at
  from public.trip_tracking_links l
  join public.trips t on t.id = l.trip_id and t.org_id = l.org_id
  left join public.org o on o.id = l.org_id
  left join public.drivers d on d.id = t.driver_id
  left join public.users u on u.uuid = d.uuid
  left join lateral (
    select vv.name, vv.license_plate from public.vehicles vv
    where vv.driver_id = t.driver_id and vv.org_id = t.org_id
    order by vv.id limit 1
  ) v on true
  where l.token = p_token
    and l.revoked_at is null
    and l.expires_at > now()
  limit 1;
$$;

revoke all on function public.trip_tracking(text) from public;
grant execute on function public.trip_tracking(text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Notification templates
-- ---------------------------------------------------------------------------
create table if not exists public.notification_templates (
  org_id      bigint not null references public.org (id) on delete cascade,
  event       text not null,
  channel     text not null,
  subject     text null,
  body        text not null,
  enabled     boolean not null default false,
  updated_at  timestamptz not null default now(),
  updated_by  bigint null references public.users (id) on delete set null,
  primary key (org_id, event, channel),
  constraint notification_templates_event_check check (event in (
    'trip_booked', 'driver_assigned', 'driver_on_the_way', 'trip_reminder', 'trip_cancelled'
  )),
  constraint notification_templates_channel_check check (channel in ('sms', 'email')),
  constraint notification_templates_body_check check (length(body) between 1 and 2000)
);

alter table public.notification_templates enable row level security;

drop policy if exists notification_templates_staff on public.notification_templates;
create policy notification_templates_staff on public.notification_templates for all to authenticated
  using (public.rls_is_org_staff(org_id)) with check (public.rls_is_org_staff(org_id));

grant select, insert, update, delete on public.notification_templates to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Levels of service and EDI identifiers on the org's dispatch settings
-- ---------------------------------------------------------------------------
alter table public.dispatch_settings
  -- { "amb": { "load": 0, "unload": 0 }, "wch": { "load": 5, "unload": 5 }, ... } in minutes.
  add column if not exists service_levels jsonb not null
    default '{"amb":{"load":0,"unload":0},"wch":{"load":5,"unload":5},"str":{"load":10,"unload":10},"brk":{"load":0,"unload":0}}'::jsonb,
  add column if not exists billing_npi text null,
  add column if not exists billing_tax_id text null,
  -- Billing provider address for claim files: { "street", "city", "state", "zipcode", "phone" }.
  add column if not exists billing_address jsonb null;

alter table public.funding_sources
  add column if not exists payer_id text null;

-- ---------------------------------------------------------------------------
-- 4. Weekly driver shift templates
-- ---------------------------------------------------------------------------
create table if not exists public.driver_shift_templates (
  id          bigserial primary key,
  org_id      bigint not null references public.org (id) on delete cascade,
  driver_id   bigint not null references public.drivers (id) on delete cascade,
  -- 0 = Sunday ... 6 = Saturday
  weekday     smallint not null,
  start_time  time not null,
  end_time    time not null,
  vehicle_id  bigint null references public.vehicles (id) on delete set null,
  updated_at  timestamptz not null default now(),
  constraint driver_shift_templates_weekday_check check (weekday between 0 and 6),
  constraint driver_shift_templates_one_per_day unique (driver_id, weekday)
);

create index if not exists driver_shift_templates_org_idx on public.driver_shift_templates (org_id, weekday);

alter table public.driver_shift_templates enable row level security;

drop policy if exists driver_shift_templates_select on public.driver_shift_templates;
create policy driver_shift_templates_select on public.driver_shift_templates for select to authenticated
  using (public.rls_is_org_staff(org_id) or driver_id = any(public.current_user_driver_ids()));
drop policy if exists driver_shift_templates_write on public.driver_shift_templates;
create policy driver_shift_templates_write on public.driver_shift_templates for all to authenticated
  using (public.rls_is_org_staff(org_id)) with check (public.rls_is_org_staff(org_id));

grant select, insert, update, delete on public.driver_shift_templates to authenticated;
grant usage, select on sequence public.driver_shift_templates_id_seq to authenticated;

commit;
