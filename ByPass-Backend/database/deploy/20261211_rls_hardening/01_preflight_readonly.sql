-- READ-ONLY pre-flight for migrations 20261211000100 + 20261211000200. Changes nothing.
-- Run it in the Supabase SQL editor (or psql) against production BEFORE applying, and keep the output:
--   * section A must all be 0 (no name collisions -> nothing existing gets overwritten)
--   * section B lists accounts that would lose access under the new policies; review before applying
--   * section C is the backup: restore SQL generated from the LIVE policies. Save it as
--     database/backups/pre_20261211_live_policies.sql (git-ignored is fine; it contains no data or secrets).

-- A. Name collisions with objects the migrations create (each must be 0) -------------------------------
select 'A.functions' as check, count(*) as n from pg_proc p join pg_namespace s on s.oid = p.pronamespace
 where s.nspname = 'public' and p.proname in ('rls_is_org_admin','rls_is_org_staff','rls_current_user_type',
   'rls_current_user_id','rls_current_passenger_ids','rls_is_trusted_caller','guard_users_update',
   'guard_drivers_update','guard_trips_update','guard_driver_review','rls_driver_document_object_allowed')
union all
select 'A.triggers', count(*) from pg_trigger where not tgisinternal and tgname in ('guard_users_update',
   'guard_drivers_update','guard_trips_update','guard_driver_documents_review','guard_driver_vehicle_details_review')
union all
select 'A.storage_policies', count(*) from pg_policies where schemaname = 'storage' and policyname like 'driver_documents_bucket_%'
union all
select 'A.missing_tables(expect 0)', 14 - count(*) from pg_tables where schemaname = 'public' and tablename in
  ('org','users','desktop','drivers','passengers','vehicles','funding_sources','trips','trips_cancelled_by_users',
   'pull_in_out_history','trip_routes','login_history','driver_documents','driver_vehicle_details');

-- B. Accounts the new policies would treat differently (review; ideally all 0) ------------------------
-- Active drivers whose users row is missing, not type 'driver', inactive, or in another org: they would stop
-- seeing their trips.
select 'B.driver_without_matching_user' as check, count(*) as n
  from public.drivers d left join public.users u on u.uuid = d.uuid
 where d.is_inactive is not true
   and (u.id is null or u.user_type is distinct from 'driver' or u.is_active is false or u.org_id is distinct from d.org_id)
union all
-- Passengers whose users row is in another org than the passenger: they would stop seeing their trips.
select 'B.passenger_org_mismatch', count(*)
  from public.passengers p join public.users u on u.uuid = p.uuid
 where u.org_id is distinct from p.org_id
union all
-- Office users who are neither desktop-type nor org admin: they would lose office access.
select 'B.desktop_rows_for_non_desktop_users', count(*)
  from public.desktop k join public.users u on u.uuid = k.uuid
 where u.user_type is distinct from 'desktop'
   and not exists (select 1 from public.org o where o.id = u.org_id and o.admin = u.uuid)
union all
-- Trips whose driver belongs to another org (would be hidden from that driver).
select 'B.trips_driver_other_org', count(*)
  from public.trips t join public.drivers d on d.id = t.driver_id where d.org_id is distinct from t.org_id;

-- C. Backup: restore SQL for the live policies on every affected table ---------------------------------
select string_agg(
  format('create policy %I on %I.%I as %s for %s to %s%s%s;',
    policyname, schemaname, tablename, permissive, cmd,
    (select string_agg(case when r = 'public' then 'public' else quote_ident(r) end, ', ') from unnest(roles) r),
    case when qual is not null then ' using (' || qual || ')' else '' end,
    case when with_check is not null then ' with check (' || with_check || ')' else '' end),
  E'\n' order by schemaname, tablename, policyname) as restore_sql
from pg_policies
where (schemaname = 'public' and tablename in ('org','users','desktop','drivers','passengers','vehicles',
        'funding_sources','trips','trips_cancelled_by_users','pull_in_out_history','trip_routes','login_history',
        'driver_documents','driver_vehicle_details'))
   or (schemaname = 'storage' and tablename = 'objects');
