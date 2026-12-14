-- Vehicle-specific odometer tracking for pull-out / pull-in records.
-- Rollback: database/rollbacks/20261212000100_pull_in_out_vehicle_odometer.down.sql
--
-- Odometer readings belong to a VEHICLE, not a driver. Each pull row now records which vehicle it was
-- taken in, so a vehicle keeps its own reading history while drivers are re-assigned.
-- Existing rows keep vehicle_id NULL: the historic driver->vehicle assignment is unknown, and guessing it
-- from today's vehicles.driver_id would attribute old readings to the wrong vehicle.
-- Idempotent: safe to re-run.

alter table public.pull_in_out_history
  add column if not exists vehicle_id bigint null references public.vehicles (id);

comment on column public.pull_in_out_history.vehicle_id is
  'Vehicle the pull was recorded in. Odometer history is per vehicle. NULL for rows recorded before this column existed.';

-- "Last reading for vehicle X" and per-vehicle history.
create index if not exists idx_pull_in_out_history_vehicle_time
  on public.pull_in_out_history (vehicle_id, time desc)
  where vehicle_id is not null;

-- The same physical pull (driver + vehicle + type + instant) can never be stored twice,
-- e.g. when a mobile client retries a request after a timeout.
create unique index if not exists uq_pull_in_out_history_event
  on public.pull_in_out_history (driver_id, vehicle_id, pull_type, time)
  where vehicle_id is not null and time is not null;

-- A vehicle's odometer history spans every driver who used it, but RLS only lets a driver see their own
-- pull rows. These functions expose just the odometer data of vehicles in the CALLER'S organisation, so the
-- next driver of a vehicle sees its last reading and the API can reject a lower one.
create or replace function public.vehicle_odometer_history(p_vehicle_id bigint, p_limit int default 50)
returns table (id bigint, driver_id bigint, pull_type public."PullType", odometer_reading text,
               "time" timestamptz, address text)
language sql stable security definer set search_path = public as $$
  select h.id, h.driver_id, h.pull_type, h.odometer_reading, h."time", h.address
  from public.pull_in_out_history h
  join public.vehicles v on v.id = h.vehicle_id
  where h.vehicle_id = p_vehicle_id
    and v.org_id = public.current_user_org_id()
    and h."time" is not null
  order by h."time" desc, h.id desc
  limit greatest(1, least(coalesce(p_limit, 50), 200));
$$;

-- Latest numeric reading at/before p_time ('prev') and earliest after it ('next').
create or replace function public.vehicle_odometer_neighbours(p_vehicle_id bigint, p_time timestamptz)
returns table (which text, odometer_reading text, "time" timestamptz)
language sql stable security definer set search_path = public as $$
  (select 'prev'::text, h.odometer_reading, h."time"
   from public.pull_in_out_history h join public.vehicles v on v.id = h.vehicle_id
   where h.vehicle_id = p_vehicle_id and v.org_id = public.current_user_org_id()
     and h."time" <= p_time and h.odometer_reading ~ '^[0-9]+(\.[0-9]+)?$'
   order by h."time" desc, h.id desc limit 1)
  union all
  (select 'next'::text, h.odometer_reading, h."time"
   from public.pull_in_out_history h join public.vehicles v on v.id = h.vehicle_id
   where h.vehicle_id = p_vehicle_id and v.org_id = public.current_user_org_id()
     and h."time" > p_time and h.odometer_reading ~ '^[0-9]+(\.[0-9]+)?$'
   order by h."time" asc, h.id asc limit 1);
$$;

revoke all on function public.vehicle_odometer_history(bigint, int) from public, anon;
revoke all on function public.vehicle_odometer_neighbours(bigint, timestamptz) from public, anon;
grant execute on function public.vehicle_odometer_history(bigint, int) to authenticated;
grant execute on function public.vehicle_odometer_neighbours(bigint, timestamptz) to authenticated;
