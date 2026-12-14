-- Database tests for 20261211000100_rls_tenant_isolation (run: supabase test db --workdir tests/e2e).
-- Each "blocked" case reproduces an attack that worked against the previous policies.
begin;
create extension if not exists pgtap with schema extensions;
select plan(41);

create or replace function pg_temp.act_as(p_uuid text) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', p_uuid, 'role', 'authenticated')::text, true),
         set_config('request.jwt.claim.sub', p_uuid, true);
$$;
create or replace function pg_temp.act_as_postgres() returns void language sql as $$
  select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
$$;

-- ── Driver 2 (org 1) ─────────────────────────────────────────────────────────────────────────────
select pg_temp.act_as('00000000-0000-4000-8000-000000000012');

select is((select count(*) from trips where org_id = 2)::int, 0, 'driver cannot read another org''s trips');
select ok((select count(*) from trips where org_id = 1) >= 7, 'driver reads own org trips (assigned + open pool)');
select is((select count(*) from users where org_id = 2)::int, 0, 'driver cannot read another org''s users');
select is((select count(*) from passengers where org_id = 2)::int, 0, 'driver cannot read another org''s passengers');
select ok((select count(*) from users where id = 21) = 1, 'driver reads passenger names in own org (trip cards)');
select is((select count(*) from driver_documents where driver_id <> 12)::int, 0, 'driver only sees own documents');

select throws_ok(
  $$ insert into desktop (uuid, org_id, full_dispatch) values ('00000000-0000-4000-8000-000000000012', 1, true) $$,
  '42501', null, 'driver cannot grant themselves dispatcher rights');
select throws_ok(
  $$ update users set user_type = 'desktop' where uuid = '00000000-0000-4000-8000-000000000012' $$,
  '42501', null, 'driver cannot change own role');
select throws_ok(
  $$ update users set org_id = 2 where uuid = '00000000-0000-4000-8000-000000000012' $$,
  '42501', null, 'driver cannot move to another org');
select lives_ok(
  $$ update users set mobile = '+15550009999' where uuid = '00000000-0000-4000-8000-000000000012' $$,
  'driver updates own contact field');
select lives_ok($$ update users set "fcmToken" = 'e2e-token' where id = 12 $$, 'driver saves own push token');

update users set mobile = '+19999999999' where id = 21;
select is((select mobile from users where id = 21), '+15550000021', 'driver cannot edit a passenger''s user row');

select throws_ok(
  $$ update driver_documents set review_status = 'verified' where driver_id = 12 and kind = 'driving_licence' $$,
  '42501', null, 'driver cannot verify own document');
select lives_ok(
  $$ update driver_documents set review_status = 'change_requested', review_note = 'renewed' where driver_id = 12 and kind = 'profile_photo' $$,
  'driver can request a change on a verified document');
select lives_ok(
  $$ update driver_documents set storage_path = 'orgs/1/drivers/12/driving_licence_v2.png', review_status = 'submitted' where driver_id = 12 and kind = 'driving_licence' $$,
  'driver can re-upload a submitted document');
select throws_ok(
  $$ insert into driver_documents (org_id, driver_id, kind, storage_path, review_status) values (1, 12, 'national_id', 'x.png', 'verified') $$,
  '42501', null, 'driver cannot insert a pre-verified document');
select lives_ok(
  $$ insert into driver_documents (org_id, driver_id, kind, storage_path) values (1, 12, 'national_id', 'orgs/1/drivers/12/national_id.png') $$,
  'driver can submit a new document');

select lives_ok($$ update drivers set on_break = true, last_event = 'Break', last_location = '39.8,-89.6' where id = 12 $$,
  'driver updates own live status');
select throws_ok($$ update drivers set org_id = 2 where id = 12 $$, '42501', null, 'driver cannot change own org');
update drivers set last_event = 'hijack' where id = 11;
select isnt((select last_event from drivers where id = 11), 'hijack', 'driver cannot update another driver');

select lives_ok($$ update trips set trip_status = 'started' where id = 101 $$, 'driver runs own trip');
select throws_ok($$ update trips set fixed_charges = '999' where id = 101 $$, '42501', null, 'driver cannot change trip charges');
select lives_ok($$ update trips set driver_id = 12 where id = 107 $$, 'driver claims an unassigned trip');
select lives_ok($$ update trips set driver_id = null where id = 104 $$, 'driver releases own trip to the pool');
-- iOS / Flutter decline: only trip_status changes, driver_id stays on the declining driver.
select lives_ok($$ update trips set trip_status = 'cancelled' where id = 103 $$, 'driver declines own trip (app style)');
select pg_temp.act_as('00000000-0000-4000-8000-000000000011');
update trips set trip_status = 'pending', driver_id = 11 where id = 103;
update trips set trip_status = 'cancelled' where id = 102;
select throws_ok($$ update trips set driver_id = 12 where id = 103 $$, '42501', null, 'driver cannot hand a trip to another driver');
select pg_temp.act_as_postgres();
select is((select driver_id from trips where id = 103), 11::bigint, 'another driver claims a declined trip still carrying the old driver_id');
select is((select trip_status::text from trips where id = 102), 'pending', 'driver cannot touch another driver''s active trip');
select pg_temp.act_as('00000000-0000-4000-8000-000000000012');
update trips set trip_status = 'cancelled' where id = 201;
select lives_ok($$ insert into pull_in_out_history (org_id, driver_id, pull_type, odometer_reading, unique_identifier) values (1, 12, 'pullOut', '10100', 'e2e-test-out') $$,
  'driver logs own pull-out');
select throws_ok($$ insert into pull_in_out_history (org_id, driver_id, pull_type, odometer_reading, unique_identifier) values (1, 11, 'pullOut', '1', 'e2e-forged') $$,
  '42501', null, 'driver cannot log a pull-out for another driver');
select lives_ok($$ insert into trip_routes (trip_id, lat_lon) values (101, '39.80,-89.64') $$, 'driver records breadcrumbs for own trip');

-- ── Driver 3 (org 2) ─────────────────────────────────────────────────────────────────────────────
select pg_temp.act_as('00000000-0000-4000-8000-000000000013');
select is((select count(*) from trip_routes where trip_id = 101)::int, 0, 'another org cannot read breadcrumbs');
select pg_temp.act_as_postgres();
select is((select trip_status::text from trips where id = 201), 'pending', 'org-1 driver could not cancel org-2 trip');

-- ── Passenger 1 (org 1) ──────────────────────────────────────────────────────────────────────────
select pg_temp.act_as('00000000-0000-4000-8000-000000000021');
select is((select count(*) from trips where passenger_id <> 1)::int, 0, 'passenger only sees own trips');
select lives_ok($$ update trips set passenger_feedback = '{"rating":5}' where id = 105 $$, 'passenger leaves feedback on own trip');

-- ── Org admin (org 1) ────────────────────────────────────────────────────────────────────────────
select pg_temp.act_as('00000000-0000-4000-8000-000000000001');
select lives_ok($$ update driver_documents set review_status = 'verified', reviewed_at = now() where driver_id = 12 and kind = 'driving_licence' $$,
  'office verifies a document');
select is((select count(*) from trips where org_id = 2)::int, 0, 'admin cannot read another org''s trips');
select lives_ok($$ update driver_documents set review_status = 'rejected', review_note = 'Blurry', reviewed_at = now() where driver_id = 12 and kind = 'vehicle_registration' $$,
  'office rejects a document');
-- Regression (20261211000300): after a rejection the driver must be able to upload a replacement.
select pg_temp.act_as('00000000-0000-4000-8000-000000000012');
select lives_ok($$ update driver_documents set storage_path = 'orgs/1/drivers/12/vehicle_registration_v2.png', review_status = 'submitted' where driver_id = 12 and kind = 'vehicle_registration' $$,
  'driver resubmits a rejected document');
select throws_ok($$ update driver_documents set review_status = 'verified' where driver_id = 12 and kind = 'vehicle_registration' $$,
  '42501', null, 'driver still cannot verify a resubmitted document');

-- ── Anonymous ────────────────────────────────────────────────────────────────────────────────────
select pg_temp.act_as_postgres();
select set_config('role', 'anon', true);
select is((select count(*) from trip_routes)::int, 0, 'anonymous users cannot read breadcrumbs');

select * from finish();
rollback;
