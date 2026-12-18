-- Rollback for 20261225000100_mobility_foundation.sql. Drops the whole mobility schema (accounts, roles,
-- pilots, cities, fares, audit). Run the rollbacks for 20261225000400, 000300 and 000200 first.
-- PostGIS and pg_cron are dropped only if nothing else uses them.
begin;
drop schema if exists mobility cascade;
do $$
begin
  if not exists (select 1 from cron.job) then
    drop extension if exists pg_cron;
  end if;
  if not exists (
    select 1 from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace
    where a.atttypid in (select oid from pg_type where typname in ('geography', 'geometry'))
      and n.nspname not in ('extensions', 'pg_catalog', 'information_schema') and not a.attisdropped
  ) then
    drop extension if exists postgis;
  end if;
end $$;
commit;
