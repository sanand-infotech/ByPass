-- Rollback for 20261219000100_platform_admins.sql.
-- Trip events written by the root console are relabelled 'portal' so the old check still holds.

begin;

update public.trip_events set source = 'portal' where source = 'platform';
alter table public.trip_events drop constraint if exists trip_events_source_check;
alter table public.trip_events add constraint trip_events_source_check
  check (source in ('portal', 'api', 'import'));

alter table public.org drop constraint if exists org_service_model_check;
alter table public.org drop column if exists service_model;

drop function if exists public.is_platform_admin();
drop table if exists public.platform_admins;

commit;
