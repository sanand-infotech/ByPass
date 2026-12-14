-- Tenant isolation and role guards for the core tables.
--
-- Before this migration every core table had policies of `true` for any signed-in user (and trip_routes for
-- anyone), so a user of one organisation could read and change every organisation's data, insert a
-- `desktop` row to make themselves a dispatcher, and drivers could mark their own documents verified.
--
-- Model (matches how the portal, the Flutter apps and the Android/iOS driver apps use the tables):
--   staff      = the org admin (org.admin) or an active desktop user of that org: full access to the org.
--   driver     = reads their own org's operational data; writes only their own rows / allowed fields.
--   passenger  = reads their own org's reference data and their own trips; updates their own trips.
--   service_role (edge functions, server code) bypasses RLS and the guards, as before.
-- Rollback: database/rollbacks/20261211000100_rls_tenant_isolation.down.sql

begin;

-- Helpers ------------------------------------------------------------------------------------------

create or replace function public.rls_is_org_admin(p_org_id bigint)
returns boolean language sql stable security definer set search_path = public as $$
  select p_org_id is not null and exists (select 1 from public.org o where o.id = p_org_id and o.admin = auth.uid());
$$;

create or replace function public.rls_is_org_staff(p_org_id bigint)
returns boolean language sql stable security definer set search_path = public as $$
  select p_org_id is not null
     and (p_org_id = public.current_desktop_org_id() or public.rls_is_org_admin(p_org_id));
$$;

create or replace function public.rls_current_user_type()
returns public.user_type language sql stable security definer set search_path = public as $$
  select u.user_type from public.users u where u.uuid = auth.uid() and u.is_active is not false limit 1;
$$;

create or replace function public.rls_current_user_id()
returns bigint language sql stable security definer set search_path = public as $$
  select u.id from public.users u where u.uuid = auth.uid() limit 1;
$$;

create or replace function public.rls_current_passenger_ids()
returns bigint[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(p.id), '{}'::bigint[]) from public.passengers p where p.uuid = auth.uid();
$$;

-- True for trusted server-side callers (service role, migrations, SQL editor): guards do not apply.
create or replace function public.rls_is_trusted_caller()
returns boolean language sql stable as $$
  select coalesce(auth.role(), '') = 'service_role'
      or auth.uid() is null and current_user in ('postgres', 'supabase_admin');
$$;

revoke all on function public.rls_is_org_admin(bigint), public.rls_is_org_staff(bigint), public.rls_current_user_type(),
  public.rls_current_user_id(), public.rls_current_passenger_ids(), public.rls_is_trusted_caller() from public, anon;
grant execute on function public.rls_is_org_admin(bigint), public.rls_is_org_staff(bigint), public.rls_current_user_type(),
  public.rls_current_user_id(), public.rls_current_passenger_ids(), public.rls_is_trusted_caller() to authenticated, service_role;

-- Drop the permissive policies -------------------------------------------------------------------------

do $$
declare
  r record;
begin
  for r in
    select tablename, policyname from pg_policies
    where schemaname = 'public'
      and tablename in ('org', 'users', 'desktop', 'drivers', 'passengers', 'vehicles', 'funding_sources', 'trips',
                        'trips_cancelled_by_users', 'pull_in_out_history', 'trip_routes', 'login_history',
                        'driver_documents', 'driver_vehicle_details')
  loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

-- org -------------------------------------------------------------------------------------------------
create policy org_select on public.org for select to authenticated
  using (id = public.current_user_org_id() or admin = auth.uid());
-- Organisation sign-up (desktop admin app): a user may only create an org they administer.
create policy org_insert on public.org for insert to authenticated with check (admin = auth.uid());
create policy org_update on public.org for update to authenticated
  using (admin = auth.uid()) with check (admin = auth.uid());

-- users -----------------------------------------------------------------------------------------------
create policy users_select on public.users for select to authenticated
  using (uuid = auth.uid() or org_id = public.current_user_org_id() or public.rls_is_org_staff(org_id));
-- Own row during org sign-up (org must be administered by the caller), or staff adding users to their org.
create policy users_insert on public.users for insert to authenticated
  with check ((uuid = auth.uid() and public.rls_is_org_admin(org_id)) or public.rls_is_org_staff(org_id));
create policy users_update on public.users for update to authenticated
  using (uuid = auth.uid() or public.rls_is_org_staff(org_id))
  with check (uuid = auth.uid() or public.rls_is_org_staff(org_id));

-- desktop (dispatcher permissions) --------------------------------------------------------------------
create policy desktop_select on public.desktop for select to authenticated
  using (org_id = public.current_user_org_id() or public.rls_is_org_admin(org_id));
create policy desktop_insert on public.desktop for insert to authenticated with check (public.rls_is_org_admin(org_id));
create policy desktop_update on public.desktop for update to authenticated
  using (public.rls_is_org_admin(org_id)) with check (public.rls_is_org_admin(org_id));

-- drivers ---------------------------------------------------------------------------------------------
create policy drivers_select on public.drivers for select to authenticated
  using (org_id = public.current_user_org_id() or public.rls_is_org_staff(org_id));
create policy drivers_insert on public.drivers for insert to authenticated with check (public.rls_is_org_staff(org_id));
create policy drivers_update on public.drivers for update to authenticated
  using (public.rls_is_org_staff(org_id) or uuid = auth.uid())
  with check (public.rls_is_org_staff(org_id) or uuid = auth.uid());

-- passengers, vehicles, funding sources ---------------------------------------------------------------
create policy passengers_select on public.passengers for select to authenticated
  using (org_id = public.current_user_org_id() or public.rls_is_org_staff(org_id));
create policy passengers_insert on public.passengers for insert to authenticated with check (public.rls_is_org_staff(org_id));
create policy passengers_update on public.passengers for update to authenticated
  using (public.rls_is_org_staff(org_id) or uuid = auth.uid())
  with check (public.rls_is_org_staff(org_id) or uuid = auth.uid());

create policy vehicles_select on public.vehicles for select to authenticated
  using (org_id = public.current_user_org_id() or public.rls_is_org_staff(org_id));
create policy vehicles_insert on public.vehicles for insert to authenticated with check (public.rls_is_org_staff(org_id));
create policy vehicles_update on public.vehicles for update to authenticated
  using (public.rls_is_org_staff(org_id)) with check (public.rls_is_org_staff(org_id));

create policy funding_sources_select on public.funding_sources for select to authenticated
  using (org_id = public.current_user_org_id() or public.rls_is_org_staff(org_id));
create policy funding_sources_insert on public.funding_sources for insert to authenticated with check (public.rls_is_org_staff(org_id));
create policy funding_sources_update on public.funding_sources for update to authenticated
  using (public.rls_is_org_staff(org_id)) with check (public.rls_is_org_staff(org_id));

-- trips -----------------------------------------------------------------------------------------------
-- Drivers read their org's trips (assigned, open pool, declined); passengers only their own.
create policy trips_select on public.trips for select to authenticated
  using (
    public.rls_is_org_staff(org_id)
    or (org_id = public.current_user_org_id() and public.rls_current_user_type() = 'driver')
    or passenger_id = any(public.rls_current_passenger_ids())
  );
create policy trips_insert on public.trips for insert to authenticated with check (public.rls_is_org_staff(org_id));
-- Drivers update trips assigned to them, unassigned ones, or cancelled ones (the same rule as the portal's
-- /trips/:id/claim). The iOS and Flutter apps decline a trip by setting trip_status = 'cancelled' and leave
-- driver_id on the declining driver, so another driver claiming it from the open pool must still match.
-- WITH CHECK keeps the result on the caller (or unassigned), so nobody can hand a trip to someone else.
create policy trips_update on public.trips for update to authenticated
  using (
    public.rls_is_org_staff(org_id)
    or (org_id = public.current_user_org_id() and public.rls_current_user_type() = 'driver'
        and (driver_id = any(public.current_user_driver_ids()) or driver_id is null or trip_status = 'cancelled'))
    or passenger_id = any(public.rls_current_passenger_ids())
  )
  with check (
    public.rls_is_org_staff(org_id)
    or (org_id = public.current_user_org_id() and public.rls_current_user_type() = 'driver'
        and (driver_id = any(public.current_user_driver_ids()) or driver_id is null))
    or passenger_id = any(public.rls_current_passenger_ids())
  );

-- declined trips / open pool --------------------------------------------------------------------------
create policy trips_cancelled_select on public.trips_cancelled_by_users for select to authenticated
  using (org_id = public.current_user_org_id() or public.rls_is_org_staff(org_id));
create policy trips_cancelled_insert on public.trips_cancelled_by_users for insert to authenticated
  with check (org_id = public.current_user_org_id() or public.rls_is_org_staff(org_id));
create policy trips_cancelled_update on public.trips_cancelled_by_users for update to authenticated
  using (org_id = public.current_user_org_id() or public.rls_is_org_staff(org_id))
  with check (org_id = public.current_user_org_id() or public.rls_is_org_staff(org_id));

-- pull-out / pull-in history --------------------------------------------------------------------------
create policy pull_history_select on public.pull_in_out_history for select to authenticated
  using (public.rls_is_org_staff(org_id) or driver_id = any(public.current_user_driver_ids()));
create policy pull_history_insert on public.pull_in_out_history for insert to authenticated
  with check (public.rls_is_org_staff(org_id)
              or (driver_id = any(public.current_user_driver_ids()) and org_id = public.current_user_org_id()));
create policy pull_history_update on public.pull_in_out_history for update to authenticated
  using (public.rls_is_org_staff(org_id) or driver_id = any(public.current_user_driver_ids()))
  with check (public.rls_is_org_staff(org_id)
              or (driver_id = any(public.current_user_driver_ids()) and org_id = public.current_user_org_id()));

-- trip breadcrumbs: visible / writable when the trip itself is (trips RLS applies inside the subquery) -
create policy trip_routes_select on public.trip_routes for select to authenticated
  using (exists (select 1 from public.trips t where t.id = trip_routes.trip_id));
create policy trip_routes_insert on public.trip_routes for insert to authenticated
  with check (exists (select 1 from public.trips t where t.id = trip_routes.trip_id));
create policy trip_routes_delete on public.trip_routes for delete to authenticated
  using (exists (select 1 from public.trips t where t.id = trip_routes.trip_id and public.rls_is_org_staff(t.org_id)));

-- login history ---------------------------------------------------------------------------------------
create policy login_history_select on public.login_history for select to authenticated
  using (public.rls_is_org_staff(org_id) or user_id = public.rls_current_user_id());
create policy login_history_insert on public.login_history for insert to authenticated
  with check (user_id = public.rls_current_user_id() or public.rls_is_org_staff(org_id));

-- driver documents and vehicle paperwork --------------------------------------------------------------
create policy driver_documents_select on public.driver_documents for select to authenticated
  using (public.rls_is_org_staff(org_id) or driver_id = any(public.current_user_driver_ids()));
create policy driver_documents_insert on public.driver_documents for insert to authenticated
  with check (public.rls_is_org_staff(org_id)
              or (driver_id = any(public.current_user_driver_ids()) and org_id = public.current_user_org_id()));
create policy driver_documents_update on public.driver_documents for update to authenticated
  using (public.rls_is_org_staff(org_id) or driver_id = any(public.current_user_driver_ids()))
  with check (public.rls_is_org_staff(org_id)
              or (driver_id = any(public.current_user_driver_ids()) and org_id = public.current_user_org_id()));
create policy driver_documents_delete on public.driver_documents for delete to authenticated
  using (public.rls_is_org_staff(org_id));

create policy driver_vehicle_details_select on public.driver_vehicle_details for select to authenticated
  using (public.rls_is_org_staff(org_id) or driver_id = any(public.current_user_driver_ids()));
create policy driver_vehicle_details_insert on public.driver_vehicle_details for insert to authenticated
  with check (public.rls_is_org_staff(org_id)
              or (driver_id = any(public.current_user_driver_ids()) and org_id = public.current_user_org_id()));
create policy driver_vehicle_details_update on public.driver_vehicle_details for update to authenticated
  using (public.rls_is_org_staff(org_id) or driver_id = any(public.current_user_driver_ids()))
  with check (public.rls_is_org_staff(org_id)
              or (driver_id = any(public.current_user_driver_ids()) and org_id = public.current_user_org_id()));
create policy driver_vehicle_details_delete on public.driver_vehicle_details for delete to authenticated
  using (public.rls_is_org_staff(org_id));

-- Guards: column-level rules RLS cannot express -------------------------------------------------------

-- Users may edit their own profile row but not their role, organisation, activation or identity.
-- Only the org admin may grant or remove the desktop (dispatcher) role.
create or replace function public.guard_users_update()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if public.rls_is_trusted_caller() then return new; end if;
  if public.rls_is_org_staff(old.org_id) then
    if new.org_id is distinct from old.org_id and not public.rls_is_org_staff(new.org_id) then
      raise exception 'Users can only be moved between organisations you manage' using errcode = '42501';
    end if;
    if (new.user_type is distinct from old.user_type) and 'desktop' in (old.user_type, new.user_type)
       and not public.rls_is_org_admin(old.org_id) then
      raise exception 'Only the organisation admin can change dispatcher access' using errcode = '42501';
    end if;
    return new;
  end if;
  if new.uuid is distinct from old.uuid or new.org_id is distinct from old.org_id
     or new.user_type is distinct from old.user_type or new.is_active is distinct from old.is_active
     or new.email is distinct from old.email then
    raise exception 'You cannot change your role, organisation, email or account status' using errcode = '42501';
  end if;
  return new;
end $$;

drop trigger if exists guard_users_update on public.users;
create trigger guard_users_update before update on public.users
  for each row execute function public.guard_users_update();

-- Drivers update their own live status, never their identity, organisation or activation.
create or replace function public.guard_drivers_update()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if public.rls_is_trusted_caller() or public.rls_is_org_staff(old.org_id) then return new; end if;
  if new.uuid is distinct from old.uuid or new.org_id is distinct from old.org_id
     or new.is_inactive is distinct from old.is_inactive then
    raise exception 'You cannot change your driver identity, organisation or status' using errcode = '42501';
  end if;
  return new;
end $$;

drop trigger if exists guard_drivers_update on public.drivers;
create trigger guard_drivers_update before update on public.drivers
  for each row execute function public.guard_drivers_update();

-- Drivers and passengers run trips; they never change who pays for one, its price or its organisation.
create or replace function public.guard_trips_update()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if public.rls_is_trusted_caller() or public.rls_is_org_staff(old.org_id) then return new; end if;
  if new.org_id is distinct from old.org_id or new.passenger_id is distinct from old.passenger_id
     or new.funding_source is distinct from old.funding_source
     or new.charges_per_mile is distinct from old.charges_per_mile
     or new.fixed_charges is distinct from old.fixed_charges
     or new."authorization" is distinct from old."authorization" then
    raise exception 'Only dispatch can change a trip''s organisation, passenger, funding or charges' using errcode = '42501';
  end if;
  return new;
end $$;

drop trigger if exists guard_trips_update on public.trips;
create trigger guard_trips_update before update on public.trips
  for each row execute function public.guard_trips_update();

-- Review status belongs to the office. A driver may submit (or re-submit while not locked) and may ask to
-- change a verified item; verified / change_approved and the reviewer columns are staff-only.
create or replace function public.guard_driver_review()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if public.rls_is_trusted_caller() or public.rls_is_org_staff(coalesce(old.org_id, new.org_id)) then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.review_status <> 'submitted' or new.reviewed_at is not null or new.reviewed_by is not null then
      raise exception 'New submissions start as submitted' using errcode = '42501';
    end if;
    return new;
  end if;
  if new.org_id is distinct from old.org_id or new.driver_id is distinct from old.driver_id
     or new.reviewed_at is distinct from old.reviewed_at or new.reviewed_by is distinct from old.reviewed_by then
    raise exception 'You cannot change review details' using errcode = '42501';
  end if;
  if new.review_status is distinct from old.review_status and not (
       (old.review_status in ('submitted', 'change_approved') and new.review_status = 'submitted')
    or (old.review_status = 'verified' and new.review_status = 'change_requested')
  ) then
    raise exception 'Only the office can set this review status' using errcode = '42501';
  end if;
  if old.review_status in ('verified', 'change_requested') and new.review_status = old.review_status
     and row(new.*) is distinct from row(old.*) then
    raise exception 'This item is locked until the office approves a change' using errcode = '42501';
  end if;
  return new;
end $$;

drop trigger if exists guard_driver_documents_review on public.driver_documents;
create trigger guard_driver_documents_review before insert or update on public.driver_documents
  for each row execute function public.guard_driver_review();

drop trigger if exists guard_driver_vehicle_details_review on public.driver_vehicle_details;
create trigger guard_driver_vehicle_details_review before insert or update on public.driver_vehicle_details
  for each row execute function public.guard_driver_review();

commit;
