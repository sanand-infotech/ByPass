-- Rollback for 20261213000400_dispatch_rules_and_trip_history.sql.
-- Drops the new tables and columns; the data in them is lost.

begin;

drop index if exists public.trips_billed_idx;
alter table public.trips
  drop column if exists billed_at,
  drop column if exists no_show_at;

alter table public.funding_sources drop constraint if exists funding_sources_rates_check;
alter table public.funding_sources
  drop column if exists lock_charges_after_billed,
  drop column if exists copay,
  drop column if exists per_mile_rate,
  drop column if exists base_rate,
  drop column if exists requires_authorization;

alter table public.passengers drop constraint if exists passengers_default_space_type_check;
alter table public.passengers
  drop column if exists language,
  drop column if exists home_phone,
  drop column if exists preferred_driver_id,
  drop column if exists default_funding_source_id,
  drop column if exists default_space_type;

drop table if exists public.trip_events;
drop table if exists public.dispatch_settings;

commit;
