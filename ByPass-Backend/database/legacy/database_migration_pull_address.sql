-- Street address for each pull-out / pull-in, so drivers and dispatch can read
-- where a shift started and ended without reverse-geocoding coordinates.
--
-- Written by the iOS driver app (Urban Captain) next to `lat_lon`
-- (see database_migration_pull_location.sql). The app works without this
-- column: if it is missing, it saves the pull without the address and looks the
-- address up on the device when showing history.
--
-- Idempotent: safe to re-run.

alter table public.pull_in_out_history
  add column if not exists address text null;

comment on column public.pull_in_out_history.address is
  'Street address where the driver pulled out or in, from the phone''s '
  'reverse geocoder. NULL when unknown.';
