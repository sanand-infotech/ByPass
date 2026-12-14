-- Rollback for 20261213000100_passenger_trip_access.sql
-- Restores guard_trips_update to the 20261211000100 body and removes passenger booking. No data is deleted.
-- Passengers can then update any column of their own trips again (the earlier, weaker rule) and cannot book.
begin;
drop trigger if exists guard_trips_insert on public.trips;
drop function if exists public.guard_trips_insert();
drop policy if exists trips_insert_passenger on public.trips;
drop function if exists public.current_org_time_zone();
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
commit;
