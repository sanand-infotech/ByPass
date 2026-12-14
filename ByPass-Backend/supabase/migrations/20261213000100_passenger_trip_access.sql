-- Passenger self-service on trips, for the portal's /api/v1/passenger/* routes and the rider apps.
--
-- Status in production: NOT applied. Re-runnable (policies and functions are replaced, nothing is deleted).
-- Rollback: database/rollbacks/20261213000100_passenger_trip_access.down.sql
-- Depends on: 20261211000100_rls_tenant_isolation (rls_* helpers, trips policies and guard).
--
-- Before this migration (see the RLS hardening README):
--   * trips_insert allowed staff only, so a passenger could not book a trip.
--   * trips_update let a passenger change ANY column of their own trips except org, passenger, funding, charges
--     and authorization. A passenger on a direct Supabase client could set driver_id, trip_status = 'completed',
--     the pickup codes, the driver's run details or the miles the driver covered.
--
-- After:
--   1. A passenger may INSERT a trip for themselves in their own org, but only a plain request: pending, no
--      driver, no funding source, no charges, no authorization, no codes. Dispatch decides the rest.
--   2. A passenger may still UPDATE their own trips (addresses, times, notes, pins, feedback), but not the
--      driver, codes, run details (times, signatures, driver feedback, appointment flag), the miles the driver
--      covered, or the trip's status, except cancelling before pickup.
--   3. current_org_time_zone() lets the API read the caller's org time zone without opening payment_settings.
-- Staff, drivers and the service role are unaffected.
begin;
-- 1. Passenger booking ------------------------------------------------------------------------------
drop policy if exists trips_insert_passenger on public.trips;
create policy trips_insert_passenger on public.trips for insert to authenticated
  with check (
    public.rls_current_user_type() = 'passenger'
    and passenger_id = any(public.rls_current_passenger_ids())
    and org_id = public.current_user_org_id()
  );
create or replace function public.guard_trips_insert()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  zero_money constant text := '^0*\.?0*$';
begin
  if public.rls_is_trusted_caller() or public.rls_is_org_staff(new.org_id) then return new; end if;
  if new.driver_id is not null
     or new.funding_source is not null
     or coalesce(btrim(new.charges_per_mile), '') !~ zero_money
     or coalesce(btrim(new.fixed_charges), '') !~ zero_money
     or nullif(btrim(new."authorization"), '') is not null
     or new.pick_up_otp is not null
     or new.return_pick_up_otp is not null
     or coalesce(new.trip_status::text, 'pending') <> 'pending'
     or coalesce(new.appt_completed, false)
     or coalesce(new.cancelled_by_passenger, false)
     or new.driver_feedback is not null
  then
    raise exception 'A trip request cannot set a driver, funding source, charges, codes or status' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists guard_trips_insert on public.trips;
create trigger guard_trips_insert before insert on public.trips
  for each row execute function public.guard_trips_insert();
-- 2. What a passenger may change on an existing trip ----------------------------------------------
-- Same body as 20261211000100 plus the passenger section.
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
  if public.rls_current_user_type() = 'passenger' then
    if new.driver_id is distinct from old.driver_id
       or new.pick_up_otp is distinct from old.pick_up_otp
       or new.return_pick_up_otp is distinct from old.return_pick_up_otp
       or new.order_index is distinct from old.order_index
       or new.trip_number is distinct from old.trip_number
       or new.unique_trip_number is distinct from old.unique_trip_number
       or new.appt_completed is distinct from old.appt_completed
       or new.actual_time is distinct from old.actual_time
       or new.signature_timestamp is distinct from old.signature_timestamp
       or new.appt_sign is distinct from old.appt_sign
       or new.return_sign is distinct from old.return_sign
       or new.driver_feedback is distinct from old.driver_feedback
       or new.last_event is distinct from old.last_event
       or new.last_event_for_driver is distinct from old.last_event_for_driver
       or new.last_event_for_admin is distinct from old.last_event_for_admin
       -- the passenger confirms miles from the route, but never the miles the driver actually covered
       -- compared as jsonb so 6.2 and 6.20 are the same value; a missing value counts as 0
       or coalesce(new.mileage -> 'pickup' -> 'miles_covered', '0'::jsonb) is distinct from coalesce(old.mileage -> 'pickup' -> 'miles_covered', '0'::jsonb)
       or coalesce(new.mileage -> 'return' -> 'miles_covered', '0'::jsonb) is distinct from coalesce(old.mileage -> 'return' -> 'miles_covered', '0'::jsonb)
    then
      raise exception 'Passengers cannot change the driver, pickup codes, run details or distance covered' using errcode = '42501';
    end if;
    if new.trip_status is distinct from old.trip_status
       and not (new.trip_status = 'cancelled' and old.trip_status in ('pending', 'started')) then
      raise exception 'Passengers can only cancel a trip before pickup' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
-- 3. Org time zone for the caller -------------------------------------------------------------------
create or replace function public.current_org_time_zone()
returns text language sql stable security definer set search_path = public as $$
  select ps.timezone from public.payment_settings ps where ps.org_id = public.current_user_org_id() limit 1;
$$;
revoke all on function public.guard_trips_insert(), public.current_org_time_zone() from public, anon;
grant execute on function public.current_org_time_zone() to authenticated, service_role;
commit;
