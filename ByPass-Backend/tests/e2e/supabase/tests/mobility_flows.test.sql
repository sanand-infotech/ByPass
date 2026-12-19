-- Day 14 database tests for the mobility module: security invariants across the schema, dispatch matching,
-- state changes that must be refused, parcels (codes, photos, tracking) and payments (collect, admin
-- changes, earnings). Complements mobility_rls.test.sql.
-- Run: tests/e2e/scripts/build-migrations.sh, then supabase test db --workdir tests/e2e
begin;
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

-- ===================================================================================================
-- 1. Security invariants (whole mobility schema)
-- ===================================================================================================
select pg_temp.act_as_postgres();
select is((select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'mobility' and c.relkind in ('r', 'p') and not c.relrowsecurity), 0,
  'every mobility table has row-level security on');
select is((select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'mobility' and c.relkind in ('r', 'p', 'v', 'm')
             and (has_table_privilege('anon', c.oid, 'select') or has_table_privilege('anon', c.oid, 'insert')
               or has_table_privilege('anon', c.oid, 'update') or has_table_privilege('anon', c.oid, 'delete'))), 0,
  'signed-out callers have no access to any mobility table or view');
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'mobility' and has_function_privilege('anon', p.oid, 'execute')), 0,
  'signed-out callers cannot run any mobility function');
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'mobility' and p.prosecdef
             and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')), 0,
  'every security-definer function pins its search_path');
select is((select array_agg(c.relname::text order by c.relname) from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'mobility' and c.relkind in ('r', 'p')
             and (has_table_privilege('authenticated', c.oid, 'insert') or has_table_privilege('authenticated', c.oid, 'update')
               or has_table_privilege('authenticated', c.oid, 'delete'))), array['saved_places'],
  'apps write only their saved places directly; everything else goes through checked functions');
select is((select array_agg(c.relname::text order by c.relname) from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'mobility' and c.relkind = 'v'
             and not coalesce(c.reloptions::text[] @> array['security_invoker=true'], false)), array['account_public', 'vehicle_public'],
  'only the two trip-partner views run as owner (they filter by shares_trip_with)');
select is((select count(*)::int from storage.buckets where id in ('mobility-documents', 'mobility-trips') and not public
           and file_size_limit is not null and allowed_mime_types is not null), 2,
  'pilot documents and trip photos are private buckets with size and type limits');

-- Functions only the server (service role) may run: none of these are callable from an app.
select is((select array_agg(f order by f) from unnest(array[
    'mobility.dispatch_request(bigint)', 'mobility.check_code(bigint,bigint,mobility.secret_kind,text)',
    'mobility.new_secret(bigint,bigint,mobility.secret_kind)', 'mobility.queue_push(uuid,text,text,jsonb,timestamp with time zone)',
    'mobility.claim_pushes(integer)', 'mobility.track_parcel(text)', 'mobility.set_presence(uuid,mobility.presence_state)',
    'mobility.nearby_pilots(double precision,double precision,smallint,mobility.request_kind)',
    'mobility.admin_set_payment(uuid,bigint,mobility.payment_status,text)',
    'mobility.admin_review_pilot(uuid,uuid,boolean,text)', 'mobility.audit(text,text,text,jsonb)'
  ]) f where has_function_privilege('authenticated', f::regprocedure, 'execute')), null,
  'server-only functions (dispatch, codes, push queue, tracking, admin) are not callable by apps');

-- ===================================================================================================
-- 2. Fixtures: one city, pilots in different situations, a sender and an outsider
-- ===================================================================================================
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, recovery_token,
  email_change_token_new, email_change)
select '00000000-0000-0000-0000-000000000000', u.id::uuid, 'authenticated', 'authenticated', u.email, '', now(),
  '{"provider":"google","providers":["google"]}', '{}', now(), now(), '', '', '', ''
from (values
  ('00000000-0000-4000-9200-000000000001', 'near-auto@example.test'),
  ('00000000-0000-4000-9200-000000000002', 'rides-only@example.test'),
  ('00000000-0000-4000-9200-000000000003', 'car@example.test'),
  ('00000000-0000-4000-9200-000000000004', 'stale@example.test'),
  ('00000000-0000-4000-9200-000000000005', 'far@example.test'),
  ('00000000-0000-4000-9200-000000000006', 'offline@example.test'),
  ('00000000-0000-4000-9200-000000000011', 'sender@example.test'),
  ('00000000-0000-4000-9200-000000000012', 'outsider@example.test')
) as u(id, email);

insert into mobility.cities (name, state, center, active) values ('Ahmedabad', 'Gujarat', mobility.make_point(23.0225, 72.5714), true);
insert into mobility.fare_rules (city_id, vehicle_type, service, base_paise, per_km_paise, per_min_paise, minimum_paise,
  free_wait_min, wait_per_min_paise, parcel_medium_paise, parcel_large_paise, parcel_max_kg, shared_max_per_km_paise,
  commission_pct, active)
select c.id, vt.v::mobility.vehicle_type, s.service::mobility.service_kind, 3000, 1200, 150, 4000, 3, 150, 2000, 4000, 20, 300, 10, true
from mobility.cities c cross join (values ('ride'), ('parcel')) as s(service) cross join (values ('auto'), ('car')) as vt(v);
insert into mobility.dispatch_settings (city_id) select id from mobility.cities;

create or replace function pg_temp.pilot(p_id uuid, p_name text, p_type mobility.vehicle_type, p_reg text) returns void
language plpgsql as $$
declare v_vehicle bigint; v_city smallint := (select id from mobility.cities limit 1);
begin
  insert into mobility.accounts (id, name, email, mobile, city_id)
  values (p_id, p_name, p_name || '@pilot.test', '+9197' || right(replace(p_id::text, '-', ''), 8), v_city);
  insert into mobility.account_roles (account_id, role, status) values (p_id, 'pilot', 'active');
  insert into mobility.pilot_vehicles (pilot_id, vehicle_type, make, model, colour, registration, seats, status)
  values (p_id, p_type, 'Bajaj', 'RE', 'Green', p_reg, 3, 'approved') returning id into v_vehicle;
  insert into mobility.pilot_profiles (account_id, verification, licence_number, city_id, active_vehicle_id)
  values (p_id, 'approved', 'GJ01' || right(replace(p_id::text, '-', ''), 11), v_city, v_vehicle);
  insert into mobility.pilot_presence (account_id) values (p_id) on conflict do nothing;
end $$;
select pg_temp.pilot('00000000-0000-4000-9200-000000000001', 'Nia Near', 'auto', 'GJ01TT0001');
select pg_temp.pilot('00000000-0000-4000-9200-000000000002', 'Raj Rides', 'auto', 'GJ01TT0002');
select pg_temp.pilot('00000000-0000-4000-9200-000000000003', 'Cai Car', 'car', 'GJ01TT0003');
select pg_temp.pilot('00000000-0000-4000-9200-000000000004', 'Sid Stale', 'auto', 'GJ01TT0004');
select pg_temp.pilot('00000000-0000-4000-9200-000000000005', 'Fay Far', 'auto', 'GJ01TT0005');
select pg_temp.pilot('00000000-0000-4000-9200-000000000006', 'Oz Offline', 'auto', 'GJ01TT0006');
insert into mobility.accounts (id, name, email, mobile, city_id)
select u.id::uuid, u.name, u.email, u.mobile, (select id from mobility.cities limit 1)
from (values ('00000000-0000-4000-9200-000000000011', 'Sana Sender', 'sender@example.test', '+919811100011'),
             ('00000000-0000-4000-9200-000000000012', 'Otto Outsider', 'outsider@example.test', '+919811100012')) u(id, name, email, mobile);
insert into mobility.account_roles (account_id, role, status)
values ('00000000-0000-4000-9200-000000000011', 'passenger', 'active'), ('00000000-0000-4000-9200-000000000012', 'passenger', 'active');

-- Pickup is Law Garden (23.0300, 72.5600).
create or replace function pg_temp.online(p_id text, p_parcels boolean, p_lat double precision, p_lng double precision) returns void
language plpgsql as $$
begin
  perform pg_temp.act_as(p_id);
  perform mobility.set_availability(p_online => true, p_quick_ride => true, p_parcels => p_parcels);
  perform mobility.ping(p_lat, p_lng);
end $$;
select pg_temp.online('00000000-0000-4000-9200-000000000001', true, 23.0300, 72.5600);   -- at the pickup, parcels on
select pg_temp.online('00000000-0000-4000-9200-000000000002', false, 23.0390, 72.5600);  -- 1 km away, rides only
select pg_temp.online('00000000-0000-4000-9200-000000000003', true, 23.0300, 72.5601);   -- at the pickup, but a car
select pg_temp.online('00000000-0000-4000-9200-000000000004', true, 23.0300, 72.5602);   -- at the pickup, position will go stale
select pg_temp.online('00000000-0000-4000-9200-000000000005', true, 23.2000, 72.5600);   -- about 19 km away
select pg_temp.act_as_postgres();
update mobility.pilot_presence set updated_at = now() - interval '5 minutes' where account_id = '00000000-0000-4000-9200-000000000004';

create or replace function pg_temp.quote(p_id uuid, p_service text) returns void language sql as $$
  insert into mobility.fare_quotes (id, account_id, service, city_id, pickup_name, pickup_point, drop_name, drop_point,
    route_km, route_min, fares)
  select p_id, '00000000-0000-4000-9200-000000000011', p_service::mobility.service_kind, c.id,
    'Law Garden', mobility.make_point(23.0300, 72.5600), 'Kankaria Lake', mobility.make_point(23.0063, 72.6012), 6.2, 18,
    jsonb_build_object('auto', jsonb_build_object('fare_paise', 14200,
      'fare_rule_id', (select id from mobility.fare_rules where service = p_service::mobility.service_kind and vehicle_type = 'auto' and active)))
  from mobility.cities c;
$$;

-- ===================================================================================================
-- 3. Dispatch matching (auto ride)
-- ===================================================================================================
select pg_temp.act_as_service();
select pg_temp.quote('00000000-0000-4000-a200-000000000001', 'ride');
select pg_temp.act_as('00000000-0000-4000-9200-000000000011');
select set_config('test.ride', mobility.create_request('00000000-0000-4000-a200-000000000001', 'auto')::text, true);
select pg_temp.act_as_service();
select is((select array_agg(pilot_id::text order by distance_m)
           from mobility.dispatch_request((current_setting('test.ride')::jsonb ->> 'request_id')::bigint)),
  array['00000000-0000-4000-9200-000000000001', '00000000-0000-4000-9200-000000000002'],
  'only fresh, online auto pilots within the radius get the offer, nearest first (not the car, stale, far or offline pilot)');
select is((select count(*)::int from mobility.dispatch_request((current_setting('test.ride')::jsonb ->> 'request_id')::bigint)), 0,
  'a second dispatch run does not offer again while offers are pending');

-- ===================================================================================================
-- 4. State changes that must be refused
-- ===================================================================================================
select pg_temp.act_as('00000000-0000-4000-9200-000000000002');
select throws_ok(format($$ select mobility.arrived_pickup(%s) $$, current_setting('test.ride')::jsonb ->> 'request_id'),
  'P0001', null, 'a pilot cannot mark arrival before accepting');
select pg_temp.act_as('00000000-0000-4000-9200-000000000001');
select lives_ok(format($$ select mobility.accept_offer(%s) $$, current_setting('test.ride')::jsonb ->> 'request_id'), 'nearest pilot accepts');
select throws_ok(format($$ select mobility.start_request(%s, '0000') $$, current_setting('test.ride')::jsonb ->> 'request_id'),
  'P0001', 'invalid_state', 'the trip cannot start before the pilot is at the pickup');
select throws_ok(format($$ select mobility.complete_request(%s) $$, current_setting('test.ride')::jsonb ->> 'request_id'),
  'P0001', 'invalid_state', 'the trip cannot end before it starts');
select pg_temp.act_as('00000000-0000-4000-9200-000000000002');
select throws_ok(format($$ select mobility.arrived_pickup(%s) $$, current_setting('test.ride')::jsonb ->> 'request_id'),
  'P0001', null, 'the pilot who lost the race cannot act on the trip');
select is((select count(*)::int from mobility.ride_requests), 0, 'the pilot who lost the race cannot read the trip');
select pg_temp.act_as('00000000-0000-4000-9200-000000000012');
select throws_ok(format($$ select mobility.cancel_request(%s, 'not mine') $$, current_setting('test.ride')::jsonb ->> 'request_id'),
  'P0001', null, 'an outsider cannot cancel someone else''s trip');
select throws_ok(format($$ select mobility.new_code(p_request_id => %s) $$, current_setting('test.ride')::jsonb ->> 'request_id'),
  'P0001', 'not_found', 'an outsider cannot get a new code for someone else''s trip');

select pg_temp.act_as('00000000-0000-4000-9200-000000000001');
select lives_ok(format($$ select mobility.arrived_pickup(%s) $$, current_setting('test.ride')::jsonb ->> 'request_id'), 'pilot arrives');
select is((mobility.start_request((current_setting('test.ride')::jsonb ->> 'request_id')::bigint,
  current_setting('test.ride')::jsonb ->> 'pickup_otp') ->> 'ok')::boolean, true, 'the right code starts the ride');
select is((select state::text from mobility.pilot_presence), 'on_trip', 'the pilot is on a trip');

select pg_temp.act_as('00000000-0000-4000-9200-000000000011');
select throws_ok(format($$ select mobility.cancel_request(%s, 'changed my mind') $$, current_setting('test.ride')::jsonb ->> 'request_id'),
  'P0001', null, 'a passenger cannot cancel once on board');
select throws_ok(format($$ select mobility.new_code(p_request_id => %s) $$, current_setting('test.ride')::jsonb ->> 'request_id'),
  'P0001', 'not_found', 'no new pickup code once a ride is under way');

-- A pilot on a trip gets no new offers.
select pg_temp.act_as_service();
select pg_temp.quote('00000000-0000-4000-a200-000000000002', 'ride');
select pg_temp.act_as('00000000-0000-4000-9200-000000000012');
-- The outsider can't use the sender's quote.
select throws_ok($$ select mobility.create_request('00000000-0000-4000-a200-000000000002', 'auto') $$,
  'P0001', 'not_found', 'a quote belongs to the person who asked for it');
select pg_temp.act_as('00000000-0000-4000-9200-000000000011');
select throws_ok($$ select mobility.create_request('00000000-0000-4000-a200-000000000002', 'auto') $$,
  '23505', null, 'one open trip at a time per passenger (unique index)');

select pg_temp.act_as('00000000-0000-4000-9200-000000000001');
select lives_ok(format($$ select mobility.complete_request(%s) $$, current_setting('test.ride')::jsonb ->> 'request_id'), 'pilot ends the ride');
select is((select state::text from mobility.pilot_presence), 'online', 'pilot is back online after the ride');

-- ===================================================================================================
-- 5. Payments: who sees and changes what
-- ===================================================================================================
select set_config('test.payment', (select id::text from mobility.payments), true);
select is((select amount_paise from mobility.payments), 14200, 'pilot sees the payment for their trip');
select is((select commission_paise from mobility.payments), 1420, 'commission is the fare rule''s 10%');
select pg_temp.act_as('00000000-0000-4000-9200-000000000011');
select is((select count(*)::int from mobility.payments), 1, 'payer sees their payment');
select throws_ok(format($$ select mobility.collect_payment(%s, 'cash') $$, current_setting('test.payment')),
  'P0001', 'invalid_state', 'the payer cannot mark their own fare as paid');
select throws_ok(format($$ update mobility.payments set status = 'collected' where id = %s $$, current_setting('test.payment')),
  '42501', null, 'nobody can change a payment row directly');
select pg_temp.act_as('00000000-0000-4000-9200-000000000002');
select is((select count(*)::int from mobility.payments), 0, 'another pilot cannot see the payment');
select throws_ok(format($$ select mobility.collect_payment(%s, 'cash') $$, current_setting('test.payment')),
  'P0001', 'invalid_state', 'another pilot cannot collect it');
select pg_temp.act_as('00000000-0000-4000-9200-000000000012');
select is((select count(*)::int from mobility.payments), 0, 'an outsider cannot see the payment');

select pg_temp.act_as('00000000-0000-4000-9200-000000000001');
select lives_ok(format($$ select mobility.collect_payment(%s, 'upi_qr') $$, current_setting('test.payment')), 'pilot collects by UPI');
select throws_ok(format($$ select mobility.collect_payment(%s, 'cash') $$, current_setting('test.payment')),
  'P0001', 'invalid_state', 'a fare is collected once');
select is((mobility.my_earnings(now() - interval '1 day', now() + interval '1 day') ->> 'net_paise')::int, 12780,
  'pilot''s earnings: fare minus commission');
select is((mobility.my_earnings(now() - interval '1 day', now() + interval '1 day') ->> 'upi_paise')::int, 14200, 'counted as UPI');
select pg_temp.act_as('00000000-0000-4000-9200-000000000002');
select is((mobility.my_earnings(now() - interval '1 day', now() + interval '1 day') ->> 'trips')::int, 0,
  'another pilot''s earnings do not include it');

select pg_temp.act_as_postgres();
select is((select data ->> 'type' from mobility.push_outbox where account_id = '00000000-0000-4000-9200-000000000011'
           and data ->> 'payment_id' = current_setting('test.payment')), 'payment', 'the payer gets a "payment received" push');

select pg_temp.act_as_service();
select throws_ok(format($$ select mobility.admin_set_payment('00000000-0000-4000-8000-000000000001', %s, 'refunded', '  ') $$,
  current_setting('test.payment')), 'P0001', 'reason_required', 'a refund needs a reason');
select throws_ok(format($$ select mobility.admin_set_payment('00000000-0000-4000-8000-000000000001', %s, 'waived', 'Goodwill') $$,
  current_setting('test.payment')), 'P0001', 'invalid_state', 'a collected fare cannot be waived');
select lives_ok(format($$ select mobility.admin_set_payment('00000000-0000-4000-8000-000000000001', %s, 'refunded', 'Pilot took a longer route') $$,
  current_setting('test.payment')), 'admin refunds with a reason');
select throws_ok(format($$ select mobility.admin_set_payment('00000000-0000-4000-8000-000000000001', %s, 'collected', 'Undo') $$,
  current_setting('test.payment')), 'P0001', 'invalid_state', 'a refund is final');
select is((select detail from mobility.audit_log where action = 'payment_status' and entity_id = current_setting('test.payment')),
  '{"from": "collected", "note": "Pilot took a longer route", "status": "refunded"}'::jsonb, 'the refund is audited with before, after and reason');
select is((select count(*)::int from mobility.push_outbox where account_id = '00000000-0000-4000-9200-000000000011'
           and title = 'Refund recorded'), 1, 'the payer gets a "refund recorded" push');
select pg_temp.act_as('00000000-0000-4000-9200-000000000001');
select is((mobility.my_earnings(now() - interval '1 day', now() + interval '1 day') ->> 'net_paise')::int, 0,
  'a refunded fare no longer counts as earnings');
select is((mobility.my_earnings(now() - interval '1 day', now() + interval '1 day') ->> 'refunded_paise')::int, 14200,
  'it is shown as refunded');
select pg_temp.act_as('00000000-0000-4000-9200-000000000011');
select is((select note from mobility.payments), 'Pilot took a longer route', 'the payer sees why it was refunded');

-- ===================================================================================================
-- 6. Parcels: matching, codes, photos, tracking
-- ===================================================================================================
select pg_temp.act_as_service();
select pg_temp.quote('00000000-0000-4000-a200-000000000003', 'parcel');
select pg_temp.act_as('00000000-0000-4000-9200-000000000011');
select throws_ok($$ select mobility.create_request('00000000-0000-4000-a200-000000000003', 'auto') $$,
  'P0001', 'parcel_required', 'a parcel needs receiver and size details');
select throws_ok($$ select mobility.create_request('00000000-0000-4000-a200-000000000003', 'auto', 'cash',
  '{"receiver_name":"Ravi Desai","receiver_phone":"+919876543210","size":"large","weight_kg":25,"contents":"Books"}') $$,
  'P0001', 'too_heavy', 'heavier than the city''s limit is refused');
select set_config('test.parcel', mobility.create_request('00000000-0000-4000-a200-000000000003', 'auto', 'cash',
  '{"receiver_name":"Ravi Desai","receiver_phone":"+919876543210","size":"medium","weight_kg":3,"contents":"Documents"}')::text, true);
select ok((current_setting('test.parcel')::jsonb ->> 'drop_otp') ~ '^[0-9]{4}$', 'the sender gets a delivery code');
select ok((current_setting('test.parcel')::jsonb ->> 'tracking_token') ~ '^[0-9a-f]{48}$', 'and a 192-bit tracking token');

select pg_temp.act_as_service();
select is((select array_agg(pilot_id::text)
           from mobility.dispatch_request((current_setting('test.parcel')::jsonb ->> 'request_id')::bigint)),
  array['00000000-0000-4000-9200-000000000001'], 'a parcel goes only to pilots with parcels on (not the rides-only pilot)');
select is((mobility.track_parcel(current_setting('test.parcel')::jsonb ->> 'tracking_token') ->> 'receiver_name'), 'Ravi',
  'the tracking page shows the receiver''s first name only');
select ok(mobility.track_parcel(current_setting('test.parcel')::jsonb ->> 'tracking_token')::text !~ '98765',
  'the tracking page never shows a phone number');
select is(mobility.track_parcel(repeat('0', 48)), null, 'a wrong tracking token shows nothing');
select is(mobility.track_parcel('not-a-token'), null, 'a malformed tracking token shows nothing');

select pg_temp.act_as('00000000-0000-4000-9200-000000000001');
select lives_ok(format($$ select mobility.accept_offer(%1$s); select mobility.arrived_pickup(%1$s) $$,
  current_setting('test.parcel')::jsonb ->> 'request_id'), 'pilot accepts and arrives');
select throws_ok(format($$ select mobility.start_request(%s, %L) $$, current_setting('test.parcel')::jsonb ->> 'request_id',
  current_setting('test.parcel')::jsonb ->> 'pickup_otp'), 'P0001', 'photo_required', 'a parcel pickup needs a photo');
select throws_ok(format($$ select mobility.start_request(%s, %L, 'requests/999999/pickup_photo/x.jpg') $$,
  current_setting('test.parcel')::jsonb ->> 'request_id', current_setting('test.parcel')::jsonb ->> 'pickup_otp'),
  'P0001', 'photo_required', 'a photo from another trip is refused');
select is((mobility.start_request((current_setting('test.parcel')::jsonb ->> 'request_id')::bigint,
  current_setting('test.parcel')::jsonb ->> 'pickup_otp',
  'requests/' || (current_setting('test.parcel')::jsonb ->> 'request_id') || '/pickup_photo/a.jpg') ->> 'ok')::boolean, true,
  'code and photo start the delivery');
select throws_ok(format($$ select mobility.complete_request(%s, %L, %L) $$, current_setting('test.parcel')::jsonb ->> 'request_id',
  current_setting('test.parcel')::jsonb ->> 'drop_otp',
  'requests/' || (current_setting('test.parcel')::jsonb ->> 'request_id') || '/delivery_photo/b.jpg'),
  'P0001', 'invalid_state', 'a parcel cannot be delivered before the pilot is at the drop');

-- Delivery-code guessing: 5 tries, then locked; the sender can issue a new code at most 3 times.
select pg_temp.act_as_postgres();
update mobility.ride_requests set status = 'arrived_drop', arrived_drop_at = now()
where id = (current_setting('test.parcel')::jsonb ->> 'request_id')::bigint;
select set_config('test.wrongdrop', case when current_setting('test.parcel')::jsonb ->> 'drop_otp' = '0000' then '1111' else '0000' end, true);
select pg_temp.act_as_service();
select is((mobility.check_code((current_setting('test.parcel')::jsonb ->> 'request_id')::bigint, null, 'drop_otp',
  current_setting('test.wrongdrop')) ->> 'attempts_left')::int, 4, 'a wrong delivery code leaves 4 tries');
select is((mobility.check_code((current_setting('test.parcel')::jsonb ->> 'request_id')::bigint, null, 'drop_otp', 'abcd') ->> 'error'),
  'otp_incorrect', 'a non-numeric code counts as wrong');
select lives_ok(format($$ select mobility.check_code(%s, null, 'drop_otp', %L) from generate_series(1, 3) $$,
  current_setting('test.parcel')::jsonb ->> 'request_id', current_setting('test.wrongdrop')), 'three more wrong codes');
select is((mobility.check_code((current_setting('test.parcel')::jsonb ->> 'request_id')::bigint, null, 'drop_otp',
  current_setting('test.parcel')::jsonb ->> 'drop_otp') ->> 'error'), 'otp_locked', 'locked after 5 wrong codes, even for the right one');
select pg_temp.act_as('00000000-0000-4000-9200-000000000011');
select ok(mobility.new_code(p_request_id => (current_setting('test.parcel')::jsonb ->> 'request_id')::bigint) ~ '^[0-9]{4}$', 'new code 1');
select ok(mobility.new_code(p_request_id => (current_setting('test.parcel')::jsonb ->> 'request_id')::bigint) ~ '^[0-9]{4}$', 'new code 2');
select set_config('test.drop3', mobility.new_code(p_request_id => (current_setting('test.parcel')::jsonb ->> 'request_id')::bigint), true);
select throws_ok(format($$ select mobility.new_code(p_request_id => %s) $$, current_setting('test.parcel')::jsonb ->> 'request_id'),
  'P0001', 'too_many_codes', 'at most 3 new codes per trip, so at most 20 guesses in all');
select pg_temp.act_as_postgres();
select is((select count(*)::int from mobility.audit_log where action = 'code_wrong'
           and entity_id = (select id::text from mobility.trip_secrets where kind = 'drop_otp'
                            and request_id = (current_setting('test.parcel')::jsonb ->> 'request_id')::bigint)), 5,
  'every wrong code is audited');
select pg_temp.act_as('00000000-0000-4000-9200-000000000001');
select lives_ok(format($$ select mobility.complete_request(%s, %L, %L) $$, current_setting('test.parcel')::jsonb ->> 'request_id',
  current_setting('test.drop3'), 'requests/' || (current_setting('test.parcel')::jsonb ->> 'request_id') || '/delivery_photo/b.jpg'),
  'the newest code and a photo deliver the parcel');
select pg_temp.act_as_service();
select is((mobility.track_parcel(current_setting('test.parcel')::jsonb ->> 'tracking_token') ->> 'status'), 'completed',
  'the receiver sees it delivered');
select is((mobility.track_parcel(current_setting('test.parcel')::jsonb ->> 'tracking_token') ->> 'pilot_position'), null,
  'the pilot''s position is no longer shown once delivered');
select pg_temp.act_as_postgres();
update mobility.ride_requests set completed_at = now() - interval '25 hours'
where id = (current_setting('test.parcel')::jsonb ->> 'request_id')::bigint;
select pg_temp.act_as_service();
select is(mobility.track_parcel(current_setting('test.parcel')::jsonb ->> 'tracking_token'), null,
  'the tracking link stops working 24 hours after delivery');

-- ===================================================================================================
-- 7. Location privacy
-- ===================================================================================================
select pg_temp.act_as('00000000-0000-4000-9200-000000000011');
select is((select count(*)::int from mobility.pilot_presence), 0, 'after the trips end the sender can no longer track the pilot');
select pg_temp.act_as('00000000-0000-4000-9200-000000000012');
select is((select count(*)::int from mobility.pilot_presence), 0, 'an outsider never sees pilot positions');
select is((select count(*)::int from mobility.account_public), 1, 'an outsider sees no one else''s name');
select is((select count(*)::int from mobility.vehicle_public), 0, 'an outsider sees no vehicles');
select pg_temp.act_as('00000000-0000-4000-9200-000000000002');
select is((select count(*)::int from mobility.pilot_presence), 1, 'a pilot sees only their own position');

select * from finish();
rollback;
