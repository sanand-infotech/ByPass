-- READ-ONLY check for 20261213000100_passenger_trip_access and 20261213000200_notifications_inbox.
-- Safe on production: it only reads the catalog, writes nothing and needs no seed data.
-- Every row should show ok = true. (The pgTAP files in tests/e2e need the e2e seed and refuse to run elsewhere.)
select check_name, ok, detail from (
  select 1 as n, 'trips_insert_passenger policy exists' as check_name,
         exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'trips'
                 and policyname = 'trips_insert_passenger' and cmd = 'INSERT') as ok, '' as detail
  union all
  select 2, 'guard_trips_insert trigger on trips',
         exists (select 1 from pg_trigger t join pg_class c on c.oid = t.tgrelid
                 where c.relname = 'trips' and t.tgname = 'guard_trips_insert' and not t.tgisinternal), ''
  union all
  select 3, 'guard_trips_update has the passenger rules',
         coalesce((select prosrc like '%Passengers can only cancel a trip before pickup%' from pg_proc
                   where proname = 'guard_trips_update' and pronamespace = 'public'::regnamespace), false), ''
  union all
  select 4, 'current_org_time_zone() exists and authenticated may call it',
         coalesce((select has_function_privilege('authenticated', p.oid, 'execute') from pg_proc p
                   where p.proname = 'current_org_time_zone' and p.pronamespace = 'public'::regnamespace), false), ''
  union all
  select 5, 'anon may not call current_org_time_zone()',
         coalesce((select not has_function_privilege('anon', p.oid, 'execute') from pg_proc p
                   where p.proname = 'current_org_time_zone' and p.pronamespace = 'public'::regnamespace), false), ''
  union all
  select 6, 'notifications table has RLS enabled',
         coalesce((select relrowsecurity from pg_class where oid = to_regclass('public.notifications')), false), ''
  union all
  select 7, 'notifications has 2 policies (select, update)',
         (select count(*) = 2 from pg_policies where schemaname = 'public' and tablename = 'notifications'),
         (select string_agg(policyname || ':' || cmd, ', ') from pg_policies where schemaname = 'public' and tablename = 'notifications')
  union all
  select 8, 'authenticated cannot insert or delete notifications',
         coalesce(not has_table_privilege('authenticated', to_regclass('public.notifications'), 'insert')
              and not has_table_privilege('authenticated', to_regclass('public.notifications'), 'delete'), false), ''
  union all
  select 9, 'authenticated may update read_at only',
         coalesce(has_column_privilege('authenticated', to_regclass('public.notifications'), 'read_at', 'update')
              and not has_column_privilege('authenticated', to_regclass('public.notifications'), 'title', 'update')
              and not has_column_privilege('authenticated', to_regclass('public.notifications'), 'user_id', 'update'), false), ''
  union all
  select 10, 'anon has no access to notifications',
         coalesce(not has_table_privilege('anon', to_regclass('public.notifications'), 'select'), false), ''
  union all
  select 11, 'notifications table exists (row estimate in detail)', to_regclass('public.notifications') is not null,
         coalesce((select reltuples::bigint::text from pg_class where oid = to_regclass('public.notifications')), 'table missing')
) checks order by n;
