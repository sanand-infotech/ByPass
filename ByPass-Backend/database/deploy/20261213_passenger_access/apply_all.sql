-- ONE-FILE apply for the passenger self-service release. Paste the whole file into the Supabase SQL editor and run.
--
-- Contains, unchanged:   supabase/migrations/20261213000100_passenger_trip_access.sql
--                        supabase/migrations/20261213000200_notifications_inbox.sql
-- Generated from those two files; edit them, not this one, then regenerate.
--
-- What it does:
--   1. Stops with an error if the RLS hardening (20261211000100) is not applied: everything here builds on it.
--   2. Skips with a NOTICE if both migrations are already in place (nothing is changed).
--   3. Otherwise applies both. They are idempotent, so a half-applied state is completed, not duplicated.
-- It all runs as one statement, so an error part way leaves the database exactly as it was.
-- Afterwards run verify_readonly.sql in this folder: every row should show ok = true.
-- Undo: database/rollbacks/20261213000200_*.down.sql (deletes stored notifications), then 20261213000100_*.down.sql.
do $apply$
declare
  v_missing_prereqs text;
  v_already_applied boolean;
begin
  -- 1. Prerequisites from 20261211000100_rls_tenant_isolation
  select string_agg(fn, ', ') into v_missing_prereqs
  from unnest(array['rls_is_org_staff', 'rls_current_user_type', 'rls_current_passenger_ids', 'rls_current_user_id',
                    'rls_is_trusted_caller', 'current_user_org_id', 'guard_trips_update']) as fn
  where not exists (select 1 from pg_proc p where p.proname = fn and p.pronamespace = 'public'::regnamespace);
  if v_missing_prereqs is not null then
    raise exception 'Apply 20261211000100_rls_tenant_isolation first. Missing: %', v_missing_prereqs;
  end if;

  -- 2. Already applied? Same tests as verify_readonly.sql.
  v_already_applied :=
        exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'trips' and policyname = 'trips_insert_passenger')
    and exists (select 1 from pg_trigger t join pg_class c on c.oid = t.tgrelid
                where c.relname = 'trips' and t.tgname = 'guard_trips_insert' and not t.tgisinternal)
    and coalesce((select prosrc like '%Passengers can only cancel a trip before pickup%' from pg_proc
                  where proname = 'guard_trips_update' and pronamespace = 'public'::regnamespace), false)
    and exists (select 1 from pg_proc where proname = 'current_org_time_zone' and pronamespace = 'public'::regnamespace)
    and coalesce((select relrowsecurity from pg_class where oid = to_regclass('public.notifications')), false)
    and (select count(*) = 2 from pg_policies where schemaname = 'public' and tablename = 'notifications')
    and coalesce(not has_table_privilege('authenticated', to_regclass('public.notifications'), 'insert'), false);
  if v_already_applied then
    raise notice 'Passenger access and notifications inbox are already applied. Nothing changed.';
    return;
  end if;

  -- 3a. 20261213000100_passenger_trip_access ------------------------------------------------------------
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

  -- 3b. 20261213000200_notifications_inbox -------------------------------------------------------------
  create table if not exists public.notifications (
    id          bigint generated by default as identity not null,
    created_at  timestamp with time zone not null default now(),
    org_id      bigint not null,
    user_id     bigint not null,
    trip_id     bigint null,
    title       text not null,
    message     text not null,
    read_at     timestamp with time zone null,
    constraint notifications_pkey primary key (id),
    constraint notifications_org_fkey foreign key (org_id) references public.org (id) on delete cascade,
    constraint notifications_user_fkey foreign key (user_id) references public.users (id) on delete cascade,
    constraint notifications_trip_fkey foreign key (trip_id) references public.trips (id) on delete set null,
    constraint notifications_title_check check (length(btrim(title)) between 1 and 200),
    constraint notifications_message_check check (length(message) between 1 and 2000)
  );
  create index if not exists idx_notifications_user_created on public.notifications (user_id, created_at desc);
  create index if not exists idx_notifications_user_unread on public.notifications (user_id) where read_at is null;
  alter table public.notifications enable row level security;
  drop policy if exists notifications_select on public.notifications;
  create policy notifications_select on public.notifications for select to authenticated
    using (user_id = public.rls_current_user_id());
  drop policy if exists notifications_update on public.notifications;
  create policy notifications_update on public.notifications for update to authenticated
    using (user_id = public.rls_current_user_id())
    with check (user_id = public.rls_current_user_id());
  -- Privileges: Supabase grants new tables to anon/authenticated by default, so take them back first.
  revoke all on public.notifications from anon, authenticated;
  grant select on public.notifications to authenticated;
  grant update (read_at) on public.notifications to authenticated;
  grant all on public.notifications to service_role;

  raise notice 'Applied 20261213000100_passenger_trip_access and 20261213000200_notifications_inbox.';
end
$apply$;