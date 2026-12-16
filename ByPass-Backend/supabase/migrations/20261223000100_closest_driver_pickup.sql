-- Pickup times from the closest driver.
--
--   pickup_calc = 'driver': the New trip form works out the pickup from the road time to the appointment and
--     the closest driver who can be there (from the garage on their first trip of the day, otherwise from the
--     drop-off before it). The portal does the calculation.
--   arrive_early_minutes: how long before the appointment the passenger should arrive, in that mode.
--   garage_address / garage_latlong: where the org's drivers start the day ("lat,lon"), for that mode and for
--     Auto-assign. NULL: the driver's last pull-out or reported position is used, as before.
--
-- Idempotent and additive: nobody's current setting changes.
-- Rollback: database/rollbacks/20261223000100_closest_driver_pickup.down.sql
begin;

alter table public.dispatch_settings
  add column if not exists arrive_early_minutes integer not null default 10,
  add column if not exists garage_address text null,
  add column if not exists garage_latlong text null;

alter table public.dispatch_settings drop constraint if exists dispatch_settings_pickup_calc_check;
alter table public.dispatch_settings
  add constraint dispatch_settings_pickup_calc_check check (pickup_calc in ('fixed', 'distance', 'driver'));

alter table public.dispatch_settings drop constraint if exists dispatch_settings_arrive_early_check;
alter table public.dispatch_settings
  add constraint dispatch_settings_arrive_early_check check (arrive_early_minutes between 0 and 240);

alter table public.dispatch_settings drop constraint if exists dispatch_settings_garage_check;
alter table public.dispatch_settings
  add constraint dispatch_settings_garage_check check (
    char_length(coalesce(garage_address, '')) <= 300
    and (garage_latlong is null or garage_latlong ~ '^-?\d{1,2}(\.\d+)?,-?\d{1,3}(\.\d+)?$')
  );

commit;

notify pgrst, 'reload schema';
