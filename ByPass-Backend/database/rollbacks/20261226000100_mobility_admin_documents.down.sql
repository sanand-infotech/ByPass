-- Rollback for 20261226000100_mobility_admin_documents.sql.
-- Removes the two functions and the owner upload/read policies. The bucket, its files, the suspended_reason column
-- and the two RESTRICTIVE policies are kept: without those, production's wide storage policies would expose the
-- pilots' documents. Drop them by hand only after the bucket is backed up and emptied.
begin;
drop function if exists mobility.admin_save_fare_rule(uuid, smallint, mobility.vehicle_type, mobility.service_kind, integer,
  integer, integer, integer, integer, integer, integer, integer, numeric, integer, numeric);
drop function if exists mobility.admin_set_account_status(uuid, uuid, mobility.account_status, text);
drop policy if exists "mobility_documents_own_insert" on storage.objects;
drop policy if exists "mobility_documents_own_select" on storage.objects;
commit;
