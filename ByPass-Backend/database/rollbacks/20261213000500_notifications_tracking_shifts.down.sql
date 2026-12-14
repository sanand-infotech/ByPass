-- Rollback for 20261213000500_notifications_tracking_shifts.sql.

begin;

drop table if exists public.driver_shift_templates;

alter table public.funding_sources drop column if exists payer_id;
alter table public.dispatch_settings
  drop column if exists billing_address,
  drop column if exists billing_tax_id,
  drop column if exists billing_npi,
  drop column if exists service_levels;

drop table if exists public.notification_templates;

drop function if exists public.trip_tracking(text);
drop table if exists public.trip_tracking_links;

commit;
