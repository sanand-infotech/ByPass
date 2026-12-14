-- Read-only checks for the public form guard release. Every row should say pass = true.
select 'table exists' as check, to_regclass('public.public_form_submissions') is not null as pass
union all
select 'rls enabled',
  coalesce((select relrowsecurity from pg_class where oid = to_regclass('public.public_form_submissions')), false)
union all
select 'no policies (service role only)',
  not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'public_form_submissions')
union all
select 'anon has no access',
  to_regclass('public.public_form_submissions') is not null
  and not has_table_privilege('anon', 'public.public_form_submissions', 'select')
  and not has_table_privilege('anon', 'public.public_form_submissions', 'insert')
union all
select 'authenticated has no access',
  to_regclass('public.public_form_submissions') is not null
  and not has_table_privilege('authenticated', 'public.public_form_submissions', 'select')
  and not has_table_privilege('authenticated', 'public.public_form_submissions', 'insert')
union all
select 'service_role can insert',
  to_regclass('public.public_form_submissions') is not null
  and has_table_privilege('service_role', 'public.public_form_submissions', 'insert')
union all
select 'indexes present',
  (select count(*) from pg_indexes where schemaname = 'public' and tablename = 'public_form_submissions'
     and indexname in ('public_form_submissions_form_email_idx', 'public_form_submissions_ip_idx',
                       'public_form_submissions_created_idx')) = 3;
