-- Database tests for the mobility module (20261225000100 to 20261225000400).
-- Run: tests/e2e/scripts/build-migrations.sh, then supabase test db --workdir tests/e2e
begin;
-- Same guard as the other e2e tests: only ever on the throwaway e2e seed database.
do $$
begin
  if not exists (select 1 from public.org where id = 1 and org_name = 'E2E Transit One') then
    raise exception 'Refusing to run: this is not the e2e seed database';
  end if;
end $$;
create extension if not exists pgtap with schema extensions;
select no_plan();

create or replace function pg_temp.act_as(p_uuid text) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', p_uuid, 'role', 'authenticated', 'aal', 'aal1')::text, true),
         set_config('request.jwt.claim.sub', p_uuid, true);
$$;
create or replace function pg_temp.act_as_service() returns void language sql as $$
  select set_config('role', 'service_role', true),
         set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true),
         set_config('request.jwt.claim.sub', '', true);
$$;
create or replace function pg_temp.act_as_postgres() returns void language sql as $$
  select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
$$;

-- Logins: two pilots, two passengers ------------------------------------------------------------------
select pg_temp.act_as_postgres();
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, recovery_token,
  email_change_token_new, email_change)
select '00000000-0000-0000-0000-000000000000', u.id::uuid, 'authenticated', 'authenticated', u.email, '', now(),
  '{"provider":"google","providers":["google"]}', '{}', now(), now(), '', '', '', ''
from (values
  ('00000000-0000-4000-9000-000000000001', 'pilot1@example.test'),
  ('00000000-0000-4000-9000-000000000002', 'pilot2@example.test'),
  ('00000000-0000-4000-9000-000000000011', 'mrider1@example.test'),
  ('00000000-0000-4000-9000-000000000012', 'mrider2@example.test')
) as u(id, email);

-- City, fares and matching settings (Ahmedabad; points are lat/lng) ------------------------------------
-- Idempotent: a rerun on a database that kept an earlier Ahmedabad row must not fail.
insert into mobility.cities (name, state, center, active)
values ('Ahmedabad', 'Gujarat', mobility.make_point(23.0225, 72.5714), true)
on conflict (name, state) do nothing;
insert into mobility.fare_rules (city_id, vehicle_type, service, base_paise, per_km_paise, per_min_paise, minimum_paise,
  free_wait_min, wait_per_min_paise, parcel_medium_paise, parcel_large_paise, parcel_max_kg, shared_max_per_km_paise,
  commission_pct, active)
select c.id, 'auto', s.service::mobility.service_kind, 3000, 1200, 150, 4000, 3, 150, 2000, 4000, 30, 300, 10, true
from mobility.cities c cross join (values ('ride'), ('parcel'), ('shared')) as s(service)
on conflict do nothing;
insert into mobility.dispatch_settings (city_id) select id from mobility.cities on conflict do nothing;

-- Signed out --------------------------------------------------------------------------------------------
select set_config('role', 'anon', true);
select throws_ok($$ select count(*) from mobility.accounts $$, '42501', null, 'anon cannot read mobility tables');
select throws_ok($$ select mobility.onboard('X', '+919800000000', null, null, null, array['passenger']::mobility.mobility_role[]) $$,
  '42501', null, 'anon cannot call mobility functions');

-- Onboarding --------------------------------------------------------------------------------------------
select pg_temp.act_as('00000000-0000-4000-9000-000000000011');
select throws_ok($$ select mobility.require_account() $$, '42501', null, 'internal helpers are not callable by apps');
select lives_ok($$ select mobility.onboard('Ria Rider', '+919800000011', (select id from mobility.cities limit 1),
  'Mum', '+919800000099', array['passenger']::mobility.mobility_role[]) $$, 'passenger signs up');
select ok(mobility.has_role('passenger'), 'passenger role is active at once');
select throws_ok($$ select mobility.onboard('Again', '+919800000011', null, null, null, array['passenger']::mobility.mobility_role[]) $$,
  'P0001', 'already_onboarded', 'cannot sign up twice');
select throws_ok($$ select mobility.update_profile(p_mobile => '12345') $$, '23514', null, 'mobile must be +91 and 10 digits');

select pg_temp.act_as('00000000-0000-4000-9000-000000000012');
select lives_ok($$ select mobility.onboard('Om Outsider', '+919800000012', null, null, null, array['passenger']::mobility.mobility_role[]) $$,
  'second passenger signs up');

select pg_temp.act_as('00000000-0000-4000-9000-000000000001');
select lives_ok($$ select mobility.onboard('Pia Pilot', '+919800000001', (select id from mobility.cities limit 1), null, null,
  array['pilot', 'passenger']::mobility.mobility_role[]) $$, 'pilot signs up with two roles');
select ok(not mobility.has_role('pilot'), 'pilot role waits for approval');
select throws_ok($$ select mobility.set_availability(p_online => true) $$, 'P0001', 'pilot_not_approved',
  'an unapproved pilot cannot go online');
select lives_ok($$ select mobility.pilot_save_onboarding('GJ0120190012345', current_date + 400, 'auto', 'Bajaj', 'RE',
  'Green', 'GJ 01 AB 1234', 3::smallint) $$, 'pilot saves licence and vehicle');
select throws_ok($$ select mobility.pilot_submit() $$, 'P0001', 'incomplete', 'cannot submit without documents');
select throws_ok($$ select mobility.pilot_add_document('photo', 'someone-else/photo.jpg') $$, 'P0001', 'invalid_path',
  'documents must be in the pilot''s own folder');
select lives_ok($$
  select mobility.pilot_add_document('driving_licence', '00000000-0000-4000-9000-000000000001/dl.jpg');
  select mobility.pilot_add_document('photo', '00000000-0000-4000-9000-000000000001/me.jpg');
  select mobility.pilot_add_document('vehicle_rc', '00000000-0000-4000-9000-000000000001/rc.jpg',
    (select active_vehicle_id from mobility.pilot_profiles));
  select mobility.pilot_add_document('insurance', '00000000-0000-4000-9000-000000000001/ins.jpg',
    (select active_vehicle_id from mobility.pilot_profiles), current_date + 300);
$$, 'pilot uploads the four documents');
select lives_ok($$ select mobility.pilot_submit() $$, 'pilot submits for review');
select throws_ok($$ select mobility.admin_review_pilot('00000000-0000-4000-9000-000000000001',
  '00000000-0000-4000-9000-000000000001', true) $$, '42501', null, 'a pilot cannot approve themselves');

select pg_temp.act_as('00000000-0000-4000-9000-000000000002');
select lives_ok($$
  select mobility.onboard('Pavan Pilot', '+919800000002', null, null, null, array['pilot']::mobility.mobility_role[]);
  select mobility.pilot_save_onboarding('GJ0120180054321', current_date + 400, 'auto', 'TVS', 'King', 'Yellow', 'GJ01CD5678', 3::smallint);
  select mobility.pilot_add_document('driving_licence', '00000000-0000-4000-9000-000000000002/dl.jpg');
  select mobility.pilot_add_document('photo', '00000000-0000-4000-9000-000000000002/me.jpg');
  select mobility.pilot_add_document('vehicle_rc', '00000000-0000-4000-9000-000000000002/rc.jpg', (select active_vehicle_id from mobility.pilot_profiles));
  select mobility.pilot_add_document('insurance', '00000000-0000-4000-9000-000000000002/ins.jpg', (select active_vehicle_id from mobility.pilot_profiles));
  select mobility.pilot_submit();
$$, 'second pilot signs up and submits');

-- Super Admin (platform API, service role) --------------------------------------------------------------
select pg_temp.act_as_service();
select lives_ok($$
  select mobility.admin_review_pilot('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-9000-000000000001', true);
  select mobility.admin_review_pilot('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-9000-000000000002', true);
$$, 'admin approves both pilots');
select is((select count(*)::int from mobility.audit_log where action = 'pilot_approve'), 2, 'approvals are audited');

-- Pilots go online near the pickup (pilot 1 at the pickup, pilot 2 about 1 km away) ------------------
select pg_temp.act_as('00000000-0000-4000-9000-000000000001');
select is(mobility.set_availability(p_online => true, p_quick_ride => true, p_parcels => true), 'online'::mobility.presence_state,
  'approved pilot goes online');
select lives_ok($$ select mobility.ping(23.0300, 72.5600) $$, 'pilot 1 sends a location');
select pg_temp.act_as('00000000-0000-4000-9000-000000000002');
select lives_ok($$ select mobility.set_availability(p_online => true, p_quick_ride => true); select mobility.ping(23.0390, 72.5600) $$,
  'pilot 2 goes online');

-- Quick ride --------------------------------------------------------------------------------------------
-- The portal (service role) writes the quote after asking Ola Maps.
select pg_temp.act_as_service();
insert into mobility.fare_quotes (id, account_id, service, city_id, pickup_name, pickup_point, drop_name, drop_point,
  route_km, route_min, fares)
select '00000000-0000-4000-a000-000000000001', '00000000-0000-4000-9000-000000000011', 'ride', c.id,
  'Law Garden', mobility.make_point(23.0300, 72.5600), 'Kankaria Lake', mobility.make_point(23.0063, 72.6012), 6.2, 18,
  jsonb_build_object('auto', jsonb_build_object('fare_paise', 13200,
    'fare_rule_id', (select id from mobility.fare_rules where service = 'ride' and active)))
from mobility.cities c;

select pg_temp.act_as('00000000-0000-4000-9000-000000000011');
select throws_ok($$ insert into mobility.ride_requests (kind, requester_id, city_id, vehicle_type, pickup_name, pickup_point,
  drop_name, drop_point, est_km, est_min, fare_paise) values ('ride', auth.uid(), 1, 'auto', 'a', mobility.make_point(23, 72),
  'b', mobility.make_point(23, 72), 1, 1, 1) $$, '42501', null, 'a passenger cannot write a request directly (fare comes from a quote)');
select set_config('test.request', mobility.create_request('00000000-0000-4000-a000-000000000001', 'auto')::text, true);
select set_config('test.wrong', case when current_setting('test.request')::jsonb ->> 'pickup_otp' = '0000' then '1111' else '0000' end, true);
select ok((current_setting('test.request')::jsonb ->> 'pickup_otp') ~ '^[0-9]{4}$', 'request returns a 4-digit pickup code');
select is((select fare_paise from mobility.ride_requests), 13200, 'fare comes from the quote');
select throws_ok($$ select mobility.create_request('00000000-0000-4000-a000-000000000001', 'auto') $$, 'P0001', 'quote_expired',
  'a quote can be used once');
select throws_ok($$ select * from mobility.trip_secrets $$, '42501', null, 'nobody signed in can read code hashes');

select pg_temp.act_as_service();
select is((select count(*)::int from mobility.dispatch_request((current_setting('test.request')::jsonb ->> 'request_id')::bigint)), 2,
  'dispatch offers the request to both nearby pilots');
select is((select pilot_id::text from mobility.request_offers order by distance_m limit 1),
  '00000000-0000-4000-9000-000000000001', 'nearest pilot first');

select pg_temp.act_as('00000000-0000-4000-9000-000000000001');
select is((select count(*)::int from mobility.ride_requests), 0, 'an offered pilot cannot read the request row');
select is((select count(*)::int from mobility.my_offers()), 1, 'an offered pilot sees the offer summary');
select is((select count(*)::int from mobility.account_public where id = '00000000-0000-4000-9000-000000000011'), 0,
  'an offered pilot does not see the passenger''s name');
select lives_ok($$ select mobility.accept_offer((select request_id from mobility.my_offers())) $$, 'pilot 1 accepts');

select pg_temp.act_as('00000000-0000-4000-9000-000000000002');
select throws_ok($$ select mobility.accept_offer((select request_id from mobility.request_offers limit 1)) $$,
  'P0001', 'already_taken', 'the second pilot loses the race');

select pg_temp.act_as('00000000-0000-4000-9000-000000000011');
select is((select count(*)::int from mobility.account_public where id = '00000000-0000-4000-9000-000000000001'), 1,
  'passenger sees the assigned pilot''s name and photo');
select is((select count(*)::int from mobility.vehicle_public), 1, 'passenger sees the pilot''s vehicle');
select is((select count(*)::int from mobility.pilot_presence), 1, 'passenger can track the assigned pilot');
select is((select count(*)::int from mobility.accounts), 1, 'passenger reads only their own account');

select pg_temp.act_as('00000000-0000-4000-9000-000000000012');
select is((select count(*)::int from mobility.ride_requests), 0, 'an outsider cannot read the request');
select is((select count(*)::int from mobility.pilot_presence), 0, 'an outsider cannot track the pilot');
select is((select count(*)::int from mobility.account_public), 1, 'an outsider sees only themselves');

select pg_temp.act_as('00000000-0000-4000-9000-000000000001');
select lives_ok($$ select mobility.arrived_pickup((select id from mobility.ride_requests)) $$, 'pilot at the pickup taps Arrived');
select is((mobility.start_request((select id from mobility.ride_requests), current_setting('test.wrong')) ->> 'error'),
  'otp_incorrect', 'a wrong code is refused');
select lives_ok($$
  select mobility.start_request((select id from mobility.ride_requests), current_setting('test.wrong'))
  from generate_series(1, 4)
$$, 'four more wrong codes');
select is((mobility.start_request((select id from mobility.ride_requests), current_setting('test.request')::jsonb ->> 'pickup_otp') ->> 'error'),
  'otp_locked', 'after 5 wrong codes even the right code is locked');

select pg_temp.act_as('00000000-0000-4000-9000-000000000011');
select set_config('test.code', mobility.new_code(p_request_id => (select id from mobility.ride_requests)), true);
select pg_temp.act_as('00000000-0000-4000-9000-000000000001');
select is((mobility.start_request((select id from mobility.ride_requests), current_setting('test.code')) ->> 'ok')::boolean, true,
  'the passenger''s new code starts the ride');
select is((select status::text from mobility.ride_requests), 'in_progress', 'ride is in progress');

-- Chat --------------------------------------------------------------------------------------------------
select pg_temp.act_as('00000000-0000-4000-9000-000000000011');
select lives_ok($$ select mobility.send_message((select id from mobility.chat_threads), 'text', 'Call me on 98765 43210 please') $$,
  'passenger sends a message');
select is((select body from mobility.trip_messages), 'Call me on •••••••••• please', 'phone numbers are masked');
select pg_temp.act_as('00000000-0000-4000-9000-000000000012');
select is((select count(*)::int from mobility.trip_messages), 0, 'an outsider cannot read the chat');
select throws_ok($$ select mobility.send_message(1, 'text', 'hi') $$, 'P0001', 'not_found', 'an outsider cannot post in the chat');

-- Completion and payment --------------------------------------------------------------------------------
select pg_temp.act_as('00000000-0000-4000-9000-000000000001');
select lives_ok($$ select mobility.complete_request((select id from mobility.ride_requests)) $$, 'pilot completes the ride');
select is((select amount_paise from mobility.payments), 13200, 'payment is due for the fare');
select is((select commission_paise from mobility.payments), 1320, 'commission is 10%');
select lives_ok($$ select mobility.collect_payment((select id from mobility.payments), 'upi_qr') $$, 'pilot confirms the UPI payment');
select is((select state::text from mobility.pilot_presence), 'online', 'pilot is back online');
select pg_temp.act_as('00000000-0000-4000-9000-000000000011');
select is((select status::text from mobility.payments), 'collected', 'passenger sees the payment as paid');
select is((select count(*)::int from mobility.pilot_presence), 0, 'tracking stops when the ride ends');

-- Shared ride -------------------------------------------------------------------------------------------
select pg_temp.act_as_service();
insert into mobility.fare_quotes (id, account_id, service, city_id, pickup_name, pickup_point, drop_name, drop_point,
  route_km, route_min, fares)
select '00000000-0000-4000-a000-000000000002', '00000000-0000-4000-9000-000000000001', 'shared', c.id,
  'Ahmedabad', mobility.make_point(23.0225, 72.5714), 'Vadodara', mobility.make_point(22.3072, 73.1812), 150, 140,
  '{"cap_paise": 45000, "suggested_paise": 36000}'
from mobility.cities c;

select pg_temp.act_as('00000000-0000-4000-9000-000000000001');
select throws_ok($$ select mobility.publish_ride('00000000-0000-4000-a000-000000000002', now() + interval '2 hours', 2::smallint, 50000) $$,
  'P0001', 'invalid_price', 'seat price cannot exceed the cap');
select lives_ok($$ select mobility.publish_ride('00000000-0000-4000-a000-000000000002', now() + interval '2 hours', 2::smallint, 36000) $$,
  'pilot publishes a shared ride');
select throws_ok($$ update mobility.scheduled_rides set seats_booked = 0 $$, '42501', null, 'a pilot cannot edit seats directly');

select pg_temp.act_as('00000000-0000-4000-9000-000000000011');
select is((select count(*)::int from mobility.scheduled_rides), 1, 'a passenger can find the open ride');
select is((mobility.book_seats((select id from mobility.scheduled_rides), 2::smallint) ->> 'otp') ~ '^[0-9]{4}$', true,
  'passenger books both seats');
select pg_temp.act_as('00000000-0000-4000-9000-000000000012');
select throws_ok($$ select mobility.book_seats((select id from mobility.scheduled_rides), 1::smallint) $$,
  'P0001', 'seats_unavailable', 'no overbooking');
select is((select count(*)::int from mobility.ride_bookings), 0, 'an outsider cannot read other bookings');
select pg_temp.act_as('00000000-0000-4000-9000-000000000001');
select is((select count(*)::int from mobility.ride_bookings), 1, 'the pilot sees bookings on their ride');
select is((select count(*)::int from mobility.audit_log), 0, 'only admins read the audit log');

-- Suspension ---------------------------------------------------------------------------------------------
select pg_temp.act_as_service();
select lives_ok($$ select mobility.admin_set_role_status('00000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-9000-000000000002', 'pilot', 'suspended', 'Documents under review') $$, 'admin suspends pilot 2');
select pg_temp.act_as('00000000-0000-4000-9000-000000000002');
select is((select state::text from mobility.pilot_presence), 'offline', 'suspending takes the pilot offline');
select throws_ok($$ select mobility.set_availability(p_online => true) $$, 'P0001', 'role_required',
  'a suspended pilot cannot go online');

select * from finish();
rollback;
