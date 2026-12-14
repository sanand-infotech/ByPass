-- READ-ONLY post-apply check. Expected: 43 public policies on the 14 tables, 5 restrictive storage policies,
-- 11 helper/guard functions, 5 guard triggers, and no permissive `true` policy left on the hardened tables.
select 'public_policies' as check, count(*) as n from pg_policies where schemaname = 'public' and tablename in
  ('org','users','desktop','drivers','passengers','vehicles','funding_sources','trips','trips_cancelled_by_users',
   'pull_in_out_history','trip_routes','login_history','driver_documents','driver_vehicle_details')
union all
select 'open_true_policies(expect 0)', count(*) from pg_policies where schemaname = 'public' and tablename in
  ('org','users','desktop','drivers','passengers','vehicles','funding_sources','trips','trips_cancelled_by_users',
   'pull_in_out_history','trip_routes','login_history','driver_documents','driver_vehicle_details')
  and (qual = 'true' or with_check = 'true')
union all
select 'storage_restrictive', count(*) from pg_policies where schemaname = 'storage' and policyname like 'driver_documents_bucket_%'
union all
select 'functions', count(*) from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public'
  and p.proname in ('rls_is_org_admin','rls_is_org_staff','rls_current_user_type','rls_current_user_id',
   'rls_current_passenger_ids','rls_is_trusted_caller','guard_users_update','guard_drivers_update',
   'guard_trips_update','guard_driver_review','rls_driver_document_object_allowed')
union all
select 'triggers', count(*) from pg_trigger where not tgisinternal and tgname like 'guard\_%';
