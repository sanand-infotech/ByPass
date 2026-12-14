-- Automatic driver assignment needs to know where a driver was when they last
-- finished work, because most NEMT trips are booked ahead of time and the
-- driver may well be offline when the booking is made.
--
-- `pull_in_out_history` recorded only the time and odometer of a shift's pull
-- out / pull in, so "where were they last time" was unanswerable and the only
-- usable signal was the live `drivers.last_location` (blank while offline) or
-- `login_history.location` (only when they had logged in recently).
--
-- This adds the missing coordinates so an offline driver can still be ranked:
-- their anchor becomes the last pull_out position, falling back to the last
-- pull_in position.
--
-- `lat_lon` matches the existing convention used by `drivers.last_location`
-- and `trip_routes.lat_lon`: the string "lat,lon", NULL when unknown.
--
-- Idempotent: safe to re-run. Existing rows stay NULL and simply fall through
-- to the next anchor source, so nothing breaks before drivers start writing
-- coordinates again.

alter table public.pull_in_out_history
  add column if not exists lat_lon text null;

comment on column public.pull_in_out_history.lat_lon is
  'Where the driver pulled out or pulled in, as "lat,lon". NULL when the '
  'location could not be obtained. Used to anchor automatic driver assignment '
  'for offline drivers.';

-- The assignment query looks at each driver's most recent row, so an index on
-- (driver_id, time desc) keeps that a single index scan per driver.
create index if not exists idx_pull_in_out_history_driver_time
  on public.pull_in_out_history (driver_id, time desc);

-- Nothing depends on coordinates, so this is purely an optimisation for the
-- automatic-assignment read path.
create index if not exists idx_pull_in_out_history_driver_pulled
  on public.pull_in_out_history (driver_id, time desc)
  where lat_lon is not null;

-- Optionally backfill anchors for existing drivers from their last login, so
-- the feature is useful immediately rather than only after each driver has
-- completed a shift on the updated app. Run this once; it is safe to skip.
--
-- insert into public.pull_in_out_history (driver_id, org_id, pull_type, time,
--   lat_lon, unique_identifier)
-- select d.id, d.org_id, 'pullOut', l.login_at, l.location,
--        d.id || '_' || to_char(l.login_at, 'YYYY_MM_DD') || '_seed'
-- from public.drivers d
-- join public.login_history l on l.user_id = d.id and l.location <> '0,0'
-- where not exists (
--   select 1 from public.pull_in_out_history p
--   where p.driver_id = d.id and p.lat_lon is not null
-- );