-- Rollback for 20261213000300_vehicle_paperwork_and_assignments.sql
-- Restores one paperwork row per driver. If a driver has rows for several vehicles, only the newest is kept
-- (the old unique key cannot hold more), so take a backup of the two tables before running this.

begin;

drop table if exists public.vehicle_driver_assignments;

drop policy if exists driver_vehicle_details_select_assigned on public.driver_vehicle_details;
drop policy if exists driver_documents_select_assigned on public.driver_documents;
-- current_user_vehicle_ids() is kept: production had it before this migration and
-- payment_profiles.payment_driver_read_profiles depends on it.

delete from public.driver_vehicle_details d
using public.driver_vehicle_details newer
where newer.org_id = d.org_id and newer.driver_id = d.driver_id
  and (newer.updated_at, newer.id) > (d.updated_at, d.id);

delete from public.driver_documents d
using public.driver_documents newer
where newer.org_id = d.org_id and newer.driver_id = d.driver_id and newer.kind = d.kind
  and (newer.updated_at, newer.id) > (d.updated_at, d.id);

alter table public.driver_vehicle_details drop constraint if exists driver_vehicle_details_org_driver_vehicle_key;
alter table public.driver_vehicle_details add constraint driver_vehicle_details_org_driver_key unique (org_id, driver_id);
alter table public.driver_documents drop constraint if exists driver_documents_org_driver_kind_vehicle_key;
alter table public.driver_documents add constraint driver_documents_org_driver_kind_key unique (org_id, driver_id, kind);

drop index if exists public.driver_vehicle_details_vehicle_idx;
drop index if exists public.driver_documents_vehicle_idx;
alter table public.driver_vehicle_details drop column if exists vehicle_id;
alter table public.driver_documents drop column if exists vehicle_id;

commit;
