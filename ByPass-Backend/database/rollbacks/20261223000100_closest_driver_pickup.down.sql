-- Rollback for 20261223000100_closest_driver_pickup.sql. Drops the saved garage and early-arrival minutes;
-- orgs using the closest driver go back to the fixed lead time.
begin;
update public.dispatch_settings set pickup_calc = 'fixed' where pickup_calc = 'driver';
alter table public.dispatch_settings drop constraint if exists dispatch_settings_pickup_calc_check;
alter table public.dispatch_settings
  add constraint dispatch_settings_pickup_calc_check check (pickup_calc in ('fixed', 'distance'));
alter table public.dispatch_settings
  drop constraint if exists dispatch_settings_arrive_early_check,
  drop constraint if exists dispatch_settings_garage_check,
  drop column if exists arrive_early_minutes,
  drop column if exists garage_address,
  drop column if exists garage_latlong;
commit;

notify pgrst, 'reload schema';
