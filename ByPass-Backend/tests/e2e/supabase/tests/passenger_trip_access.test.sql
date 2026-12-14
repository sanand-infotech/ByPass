-- Database tests for 20261213000100_passenger_trip_access (run: supabase test db --workdir tests/e2e).
-- Each "blocked" case reproduces something a passenger on a direct Supabase client could do before.
begin;
-- Refuses to run anywhere except the throwaway e2e stack (tests/e2e/supabase/seed.sql). These tests hard-code the
-- seeded ids and write rows, so on a real project they would fail and could touch real data.
do $$
begin
  if not exists (select 1 from public.org where id = 1 and org_name = 'E2E Transit One')
     or not exists (select 1 from public.users where id = 21 and email = 'rider1@example.test') then
    raise exception 'Refusing to run: this is not the e2e seed database (run: tests/e2e/scripts/build-migrations.sh, then supabase test db --workdir tests/e2e)';
  end if;
end $$;
create extension if not exists pgtap with schema extensions;
select plan(30);
create or replace function pg_temp.act_as(p_uuid text) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', p_uuid, 'role', 'authenticated')::text, true),
         set_config('request.jwt.claim.sub', p_uuid, true);
$$;
create or replace function pg_temp.act_as_postgres() returns void language sql as $$
  select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
$$;
-- ── Passenger 1 (rider1, org 1) books trips ───────────────────────────────────────────────────────────
select pg_temp.act_as('00000000-0000-4000-8000-000000000021');
select lives_ok(
  $$ insert into trips (org_id, passenger_id, trip_number, trip_type, trip_way, trip_status, trip_date, trip_time_only,
       appointment_date, appointment_time_only, pick_up_address, drop_off_address)
     values (1, 1, 'E2E-P1', 'one', 'appt', 'pending', current_date + 3, '09:00', current_date + 3, '10:00', '{"street":"1 A St"}', '{"street":"2 B St"}') $$,
  'passenger books a trip for themselves');
select throws_ok(
  $$ insert into trips (org_id, passenger_id, trip_number, trip_type, trip_status, trip_date, trip_time_only, driver_id)
     values (1, 1, 'E2E-P2', 'one', 'pending', current_date + 3, '09:00', 12) $$,
  '42501', null, 'passenger cannot book a trip with a driver already chosen');
select throws_ok(
  $$ insert into trips (org_id, passenger_id, trip_number, trip_type, trip_status, trip_date, trip_time_only)
     values (1, 2, 'E2E-P3', 'one', 'pending', current_date + 3, '09:00') $$,
  '42501', null, 'passenger cannot book a trip for another passenger');
select throws_ok(
  $$ insert into trips (org_id, passenger_id, trip_number, trip_type, trip_status, trip_date, trip_time_only)
     values (2, 1, 'E2E-P4', 'one', 'pending', current_date + 3, '09:00') $$,
  '42501', null, 'passenger cannot book a trip in another organisation');
select throws_ok(
  $$ insert into trips (org_id, passenger_id, trip_number, trip_type, trip_status, trip_date, trip_time_only, funding_source)
     values (1, 1, 'E2E-P5', 'one', 'pending', current_date + 3, '09:00', 1) $$,
  '42501', null, 'passenger cannot pick who pays');
select throws_ok(
  $$ insert into trips (org_id, passenger_id, trip_number, trip_type, trip_status, trip_date, trip_time_only, fixed_charges)
     values (1, 1, 'E2E-P6', 'one', 'pending', current_date + 3, '09:00', '50') $$,
  '42501', null, 'passenger cannot set a price');
select lives_ok(
  $$ insert into trips (org_id, passenger_id, trip_number, trip_type, trip_status, trip_date, trip_time_only, fixed_charges)
     values (1, 1, 'E2E-P7', 'one', 'pending', current_date + 4, '09:00', '0') $$,
  'a zero charge is the same as no charge');
select throws_ok(
  $$ insert into trips (org_id, passenger_id, trip_number, trip_type, trip_status, trip_date, trip_time_only)
     values (1, 1, 'E2E-P8', 'one', 'completed', current_date + 3, '09:00') $$,
  '42501', null, 'passenger cannot book a trip as completed');
select throws_ok(
  $$ insert into trips (org_id, passenger_id, trip_number, trip_type, trip_status, trip_date, trip_time_only, pick_up_otp)
     values (1, 1, 'E2E-P9', 'one', 'pending', current_date + 3, '09:00', '1234') $$,
  '42501', null, 'passenger cannot choose the pickup code');
-- ── Passenger 1 changes their own trips ───────────────────────────────────────────────────────────────
select lives_ok($$ update trips set trip_time_only = '09:30', pickup_comment = 'Gate code 1234' where id = 104 $$,
  'passenger reschedules and adds a note on their own trip');
select lives_ok(
  $$ update trips set pick_up_address = '{"street":"11 Elm St","city":"Springfield","state":"IL","zipcode":"62701"}',
       pickup_latlong = '39.80,-89.65', location_verified_by_user = true where id = 104 $$,
  'passenger moves the pickup and confirms the pin');
select lives_ok(
  $$ update trips set trip_status = 'cancelled', cancelled_by_passenger = true, user_cancellation_reason = 'Appointment moved' where id = 107 $$,
  'passenger cancels a pending trip');
select throws_ok($$ update trips set trip_status = 'pending' where id = 107 $$, '42501', null,
  'passenger cannot un-cancel a trip');
select throws_ok($$ update trips set trip_status = 'completed' where id = 101 $$, '42501', null,
  'passenger cannot mark a trip completed');
select throws_ok($$ update trips set driver_id = 11 where id = 101 $$, '42501', null,
  'passenger cannot swap the driver');
select throws_ok($$ update trips set driver_id = null where id = 101 $$, '42501', null,
  'passenger cannot unassign the driver');
select throws_ok($$ update trips set pick_up_otp = '0000' where id = 101 $$, '42501', null,
  'passenger cannot change the pickup code');
select throws_ok($$ update trips set appt_completed = true where id = 101 $$, '42501', null,
  'passenger cannot mark the appointment leg done');
select throws_ok($$ update trips set driver_feedback = '{"rating":1}' where id = 101 $$, '42501', null,
  'passenger cannot write the driver''s feedback');
select throws_ok($$ update trips set actual_time = '{"pickup":{"pickup":"2020-01-01","drop":"2020-01-01"}}' where id = 101 $$, '42501', null,
  'passenger cannot edit run times');
select lives_ok($$ update trips set passenger_feedback = '{"rating":4.5,"feedback":"Great driver"}' where id = 105 $$,
  'passenger rates a completed trip');
select lives_ok(
  $$ update trips set mileage = '{"pickup":{"miles":5.2,"miles_covered":0,"customer_miles":5.2},"return":{"miles":0,"miles_covered":0,"customer_miles":"0"}}' where id = 101 $$,
  'passenger confirms route miles without touching miles covered');
select throws_ok(
  $$ update trips set mileage = '{"pickup":{"miles":5.2,"miles_covered":99,"customer_miles":5.2},"return":{"miles":0,"miles_covered":0,"customer_miles":"0"}}' where id = 101 $$,
  '42501', null, 'passenger cannot change the miles the driver covered');
-- ── Visibility and reads ──────────────────────────────────────────────────────────────────────────────
select is((select count(*) from trips where passenger_id = 2)::int, 0, 'passenger cannot read another passenger''s trips');
update trips set pickup_comment = 'hijack' where id = 102;
select pg_temp.act_as_postgres();
select is((select pickup_comment from trips where id = 102), null, 'passenger cannot edit another passenger''s trip');
select pg_temp.act_as('00000000-0000-4000-8000-000000000021');
select is(public.current_org_time_zone(), 'America/Chicago', 'passenger reads their org time zone');
select is((select count(*) from payment_settings)::int, 0, 'passenger still cannot read payment settings');
select ok(
  (select count(*) from drivers where id = 12) = 1
  and (select count(*) from vehicles where id = 1) = 1
  and (select count(*) from users where id = 12) = 1,
  'passenger reads the driver, vehicle and user rows behind the driver card');
-- ── Staff and drivers keep working ────────────────────────────────────────────────────────────────────
select pg_temp.act_as('00000000-0000-4000-8000-000000000001');
select lives_ok(
  $$ insert into trips (org_id, passenger_id, trip_number, trip_type, trip_status, trip_date, trip_time_only, driver_id, funding_source, fixed_charges)
     values (1, 1, 'E2E-S1', 'one', 'pending', current_date + 3, '11:00', 12, 1, '40') $$,
  'dispatch still creates trips with a driver, funding and charges');
select pg_temp.act_as('00000000-0000-4000-8000-000000000012');
select lives_ok($$ update trips set trip_status = 'started', actual_time = '{"pickup":{"pickup":"2026-01-01T09:00:00Z","drop":null},"return":{"drop":null,"pickup":null}}' where id = 101 $$,
  'driver still runs their trip and records times');
select * from finish();
rollback;
