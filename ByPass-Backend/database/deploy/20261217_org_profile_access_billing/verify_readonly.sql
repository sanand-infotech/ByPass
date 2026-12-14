-- Read-only checks for the organization profile, team access and source billing release.
-- Every row should say pass = true after the migration.
select 'org profile columns' as check,
  (select count(*) from information_schema.columns
    where table_schema = 'public' and table_name = 'org'
      and column_name in ('time_zone', 'city', 'region', 'country', 'latitude', 'longitude', 'updated_at')) = 7 as pass
union all
select 'org checks present',
  (select count(*) from pg_constraint
    where conrelid = 'public.org'::regclass
      and conname in ('org_latitude_range', 'org_longitude_range', 'org_time_zone_length')) = 3
union all
select 'desktop.access column',
  exists (select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'desktop' and column_name = 'access' and data_type = 'jsonb')
union all
select 'desktop.access must be an object',
  exists (select 1 from pg_constraint where conrelid = 'public.desktop'::regclass and conname = 'desktop_access_is_object')
union all
select 'source_billing_profiles exists', to_regclass('public.source_billing_profiles') is not null
union all
select 'source_billing_profiles rls enabled',
  coalesce((select relrowsecurity from pg_class where oid = to_regclass('public.source_billing_profiles')), false)
union all
select 'source_billing_profiles 4 policies',
  (select count(*) from pg_policies where schemaname = 'public' and tablename = 'source_billing_profiles') = 4
union all
select 'one profile per source',
  exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'source_billing_profiles_source_key')
union all
select 'anon has no access',
  to_regclass('public.source_billing_profiles') is not null
  and not has_table_privilege('anon', 'public.source_billing_profiles', 'select')
union all
select 'authenticated can read and write (RLS decides rows)',
  to_regclass('public.source_billing_profiles') is not null
  and has_table_privilege('authenticated', 'public.source_billing_profiles', 'select')
  and has_table_privilege('authenticated', 'public.source_billing_profiles', 'insert')
union all
select 'staff cannot change their own access (desktop update stays owner-only)',
  exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'desktop'
            and cmd = 'UPDATE' and coalesce(qual, '') like '%rls_is_org_admin%');
