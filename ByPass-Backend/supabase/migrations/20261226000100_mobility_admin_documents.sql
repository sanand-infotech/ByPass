-- Mobility module, part 5: pilot document storage and the Super Admin actions parts 1 to 4 left out.
-- Additive only: new bucket, new policies, one new column and two new functions. Nothing existing is changed.
-- Design: docs/mobility-design.md (sections 5 and 10). Rollback: database/rollbacks/20261226000100_mobility_admin_documents.down.sql

-- 1. Pilot documents bucket ------------------------------------------------------------------------------
-- Private. Objects live at <account_id>/<file>. The portal hands the app a signed upload URL for a path in
-- the caller's own folder; Super Admin reads them through short-lived signed URLs made with the service role.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('mobility-documents', 'mobility-documents', false, 10485760, array['image/jpeg', 'image/png', 'application/pdf'])
on conflict (id) do nothing;

-- Permissive: a signed-in user may add and read files in their own folder only.
create policy "mobility_documents_own_insert" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'mobility-documents' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "mobility_documents_own_select" on storage.objects
  for select to authenticated
  using (bucket_id = 'mobility-documents' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- Restrictive: production storage.objects has wide permissive policies (insert for any signed-in user, select
-- for everyone). These are ANDed with them, so nobody but the owner (or the service role) reaches this bucket.
create policy "mobility_documents_anon_block" on storage.objects
  as restrictive for all to anon
  using (bucket_id <> 'mobility-documents')
  with check (bucket_id <> 'mobility-documents');

create policy "mobility_documents_owner_only" on storage.objects
  as restrictive for all to authenticated
  using (bucket_id <> 'mobility-documents' or (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id <> 'mobility-documents' or (storage.foldername(name))[1] = (select auth.uid())::text);

-- 2. Why an account is suspended, shown to the person in the app ------------------------------------------
alter table mobility.accounts add column if not exists suspended_reason text
  check (suspended_reason is null or length(suspended_reason) <= 500);

-- 3. Super Admin: suspend or restore a whole account ----------------------------------------------------
-- (Called by the platform API with the service role; p_admin is the signed-in admin, as in part 4.)
create function mobility.admin_set_account_status(p_admin uuid, p_account uuid, p_status mobility.account_status,
  p_reason text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_status not in ('active', 'suspended') then raise exception 'invalid_state'; end if;
  if p_status = 'suspended' and coalesce(btrim(p_reason), '') = '' then raise exception 'reason_required'; end if;
  update mobility.accounts
  set status = p_status, suspended_reason = case when p_status = 'suspended' then btrim(p_reason) end
  where id = p_account and status <> 'deleted';
  if not found then raise exception 'not_found'; end if;
  if p_status = 'suspended' then
    update mobility.pilot_presence set state = 'offline', updated_at = now() where account_id = p_account and state = 'online';
  end if;
  insert into mobility.audit_log (actor_id, actor_kind, action, entity, entity_id, detail)
  values (p_admin, 'admin', 'account_status', 'account', p_account::text,
          jsonb_build_object('status', p_status, 'reason', p_reason));
end $$;

-- 4. Super Admin: a new version of a fare rule ----------------------------------------------------------
-- The current active rule for the same city, vehicle and service is deactivated in the same transaction,
-- so trips that already used it keep pointing at the old row. Returns the new rule's id.
create function mobility.admin_save_fare_rule(
  p_admin uuid, p_city_id smallint, p_vehicle_type mobility.vehicle_type, p_service mobility.service_kind,
  p_base_paise integer, p_per_km_paise integer, p_per_min_paise integer, p_minimum_paise integer,
  p_free_wait_min integer, p_wait_per_min_paise integer, p_parcel_medium_paise integer, p_parcel_large_paise integer,
  p_parcel_max_kg numeric, p_shared_max_per_km_paise integer, p_commission_pct numeric
) returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_old bigint;
  v_new bigint;
begin
  if not exists (select 1 from mobility.cities c where c.id = p_city_id) then raise exception 'invalid_city'; end if;
  select f.id into v_old from mobility.fare_rules f
  where f.city_id = p_city_id and f.vehicle_type = p_vehicle_type and f.service = p_service and f.active
  for update;
  update mobility.fare_rules set active = false where id = v_old;
  insert into mobility.fare_rules (city_id, vehicle_type, service, base_paise, per_km_paise, per_min_paise, minimum_paise,
    free_wait_min, wait_per_min_paise, parcel_medium_paise, parcel_large_paise, parcel_max_kg, shared_max_per_km_paise,
    commission_pct, active, created_by)
  values (p_city_id, p_vehicle_type, p_service, p_base_paise, p_per_km_paise, p_per_min_paise, p_minimum_paise,
    p_free_wait_min, p_wait_per_min_paise, p_parcel_medium_paise, p_parcel_large_paise, p_parcel_max_kg,
    p_shared_max_per_km_paise, p_commission_pct, true, p_admin)
  returning id into v_new;
  insert into mobility.audit_log (actor_id, actor_kind, action, entity, entity_id, detail)
  values (p_admin, 'admin', 'fare_rule_save', 'fare_rule', v_new::text,
          jsonb_build_object('replaces', v_old, 'city_id', p_city_id, 'vehicle_type', p_vehicle_type, 'service', p_service));
  return v_new;
end $$;

-- Service role only (the platform API), like the other admin functions.
revoke all on function mobility.admin_set_account_status(uuid, uuid, mobility.account_status, text) from public, anon, authenticated;
revoke all on function mobility.admin_save_fare_rule(uuid, smallint, mobility.vehicle_type, mobility.service_kind, integer,
  integer, integer, integer, integer, integer, integer, integer, numeric, integer, numeric) from public, anon, authenticated;
grant execute on function mobility.admin_set_account_status(uuid, uuid, mobility.account_status, text) to service_role;
grant execute on function mobility.admin_save_fare_rule(uuid, smallint, mobility.vehicle_type, mobility.service_kind, integer,
  integer, integer, integer, integer, integer, integer, integer, numeric, integer, numeric) to service_role;
