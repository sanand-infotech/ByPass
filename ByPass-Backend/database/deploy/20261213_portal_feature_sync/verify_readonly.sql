-- Read-only check for the portal feature sync release. Every row should show ok = true.
-- Safe on production: it only reads the catalog. Run with: supabase db query --remote --read-only -f <this file>
select check_name, ok from (
  select 'fn driver_email_exists' check_name, exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = 'driver_email_exists') ok
  union all select 'col pull_in_out_history.address', exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'pull_in_out_history' and column_name = 'address')
  union all select 'table driver_payout_methods', to_regclass('public.driver_payout_methods') is not null
  union all select 'col driver_vehicle_details.vehicle_id', exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'driver_vehicle_details' and column_name = 'vehicle_id')
  union all select 'col driver_documents.vehicle_id', exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'driver_documents' and column_name = 'vehicle_id')
  union all select 'key driver_vehicle_details per vehicle', exists (select 1 from pg_constraint where conname = 'driver_vehicle_details_org_driver_vehicle_key')
  union all select 'table vehicle_driver_assignments', to_regclass('public.vehicle_driver_assignments') is not null
  -- Dynamic SQL so this file still runs (showing false) before the table exists.
  union all select 'vehicle_driver_assignments backfilled', case when to_regclass('public.vehicle_driver_assignments') is null then false
      else (xpath('/row/n/text()', query_to_xml(
        'select count(*) n from public.vehicles v where v.driver_id is not null and v.org_id is not null
           and not exists (select 1 from public.vehicle_driver_assignments a where a.vehicle_id = v.id and a.unassigned_at is null)',
        false, true, '')))[1]::text = '0' end
  union all select 'fn current_user_vehicle_ids skips inactive', coalesce((select pg_get_functiondef(p.oid) ilike '%in_active is not true%' from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'current_user_vehicle_ids'), false)
  union all select 'table dispatch_settings', to_regclass('public.dispatch_settings') is not null
  union all select 'table trip_events', to_regclass('public.trip_events') is not null
  union all select 'col trips.no_show_at', exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'trips' and column_name = 'no_show_at')
  union all select 'col trips.billed_at', exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'trips' and column_name = 'billed_at')
  union all select 'col funding_sources.lock_charges_after_billed', exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'funding_sources' and column_name = 'lock_charges_after_billed')
  union all select 'col passengers.preferred_driver_id', exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'passengers' and column_name = 'preferred_driver_id')
  union all select 'table trip_tracking_links', to_regclass('public.trip_tracking_links') is not null
  union all select 'fn trip_tracking', exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = 'trip_tracking')
  union all select 'table notification_templates', to_regclass('public.notification_templates') is not null
  union all select 'table driver_shift_templates', to_regclass('public.driver_shift_templates') is not null
  union all select 'col funding_sources.payer_id', exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'funding_sources' and column_name = 'payer_id')
  union all select 'fn portal_email_exists', exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = 'portal_email_exists')
  union all select 'rls on new tables', coalesce((select bool_and(c.relrowsecurity) from pg_class c where c.oid in (
      to_regclass('public.vehicle_driver_assignments'), to_regclass('public.dispatch_settings'), to_regclass('public.trip_events'),
      to_regclass('public.trip_tracking_links'), to_regclass('public.notification_templates'), to_regclass('public.driver_shift_templates'),
      to_regclass('public.driver_payout_methods'))), false)
) checks;
