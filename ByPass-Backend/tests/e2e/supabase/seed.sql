-- Synthetic seed for the LOCAL e2e stack only (tests/e2e). Never derived from production rows.
-- Every account uses an example.test address and the local-only password below; the stack is bound to
-- localhost and recreated by `supabase db reset`, so these are throwaway fixtures, not credentials.
--   admin@example.test      org 1 admin + desktop user with every permission
--   driver1@example.test    org 1 driver (no documents yet: onboarding flow)
--   driver2@example.test    org 1 driver (documents on file, trips, earnings)
--   driver3@example.test    org 2 driver (cross-tenant checks)
-- Password for all: E2e-Local-Only-1

create extension if not exists pgcrypto with schema extensions;

-- Auth users ------------------------------------------------------------------------------------------
do $$
declare
  accounts constant jsonb := '[
    {"id":"00000000-0000-4000-8000-000000000001","email":"admin@example.test"},
    {"id":"00000000-0000-4000-8000-000000000011","email":"driver1@example.test"},
    {"id":"00000000-0000-4000-8000-000000000012","email":"driver2@example.test"},
    {"id":"00000000-0000-4000-8000-000000000013","email":"driver3@example.test"},
    {"id":"00000000-0000-4000-8000-000000000021","email":"rider1@example.test"},
    {"id":"00000000-0000-4000-8000-000000000022","email":"rider2@example.test"}
  ]';
  a jsonb;
begin
  for a in select * from jsonb_array_elements(accounts) loop
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change
    ) values (
      '00000000-0000-0000-0000-000000000000', (a->>'id')::uuid, 'authenticated', 'authenticated', a->>'email',
      extensions.crypt('E2e-Local-Only-1', extensions.gen_salt('bf')), now(),
      '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', ''
    );
    insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
    values (
      gen_random_uuid(), (a->>'id')::uuid, a->>'id',
      jsonb_build_object('sub', a->>'id', 'email', a->>'email', 'email_verified', true),
      'email', now(), now(), now()
    );
  end loop;
end $$;

-- Organisations, users, roles ---------------------------------------------------------------------
insert into public.org (id, org_name, admin) overriding system value values
  (1, 'E2E Transit One', '00000000-0000-4000-8000-000000000001'),
  (2, 'E2E Transit Two', null);

insert into public.users (id, uuid, email, name, mobile, user_type, org_id, is_active, address) overriding system value values
  (1, '00000000-0000-4000-8000-000000000001', 'admin@example.test',   'Avery Admin',   '+15550000001', 'desktop',   1, true, null),
  (11,'00000000-0000-4000-8000-000000000011', 'driver1@example.test', 'Dana Newdriver','+15550000011', 'driver',    1, true, null),
  (12,'00000000-0000-4000-8000-000000000012', 'driver2@example.test', 'Riley Driver',  '+15550000012', 'driver',    1, true, null),
  (13,'00000000-0000-4000-8000-000000000013', 'driver3@example.test', 'Sam Othertenant','+15550000013','driver',    2, true, null),
  (21,'00000000-0000-4000-8000-000000000021', 'rider1@example.test',  'Pat Passenger', '+15550000021', 'passenger', 1, true, '{"street":"10 Elm St","city":"Springfield","state":"IL","zipcode":"62701"}'),
  (22,'00000000-0000-4000-8000-000000000022', 'rider2@example.test',  'Jo Rider',      '+15550000022', 'passenger', 1, true, '{"street":"22 Oak Ave","city":"Springfield","state":"IL","zipcode":"62702"}');

insert into public.desktop (id, uuid, org_id, full_passenger, full_vehicle, full_driver, full_dispatch) overriding system value values
  (1, '00000000-0000-4000-8000-000000000001', 1, true, true, true, true);

insert into public.drivers (id, uuid, org_id, blood_group, license_no, license_class, license_expiry_date, dob, last_event) overriding system value values
  (11, '00000000-0000-4000-8000-000000000011', 1, 'O+', 'E2E-LIC-11', 'C', current_date + 400, '1990-01-11', null),
  (12, '00000000-0000-4000-8000-000000000012', 1, 'A+', 'E2E-LIC-12', 'C', current_date + 400, '1988-02-12', 'Pull In'),
  (13, '00000000-0000-4000-8000-000000000013', 2, 'B+', 'E2E-LIC-13', 'C', current_date + 400, '1985-03-13', null);

insert into public.vehicles (id, org_id, name, make, model, year, license_plate, driver_id) overriding system value values
  (1, 1, 'Van 12', 'Ford', 'Transit', '2024', 'E2E-0012', 12);

insert into public.funding_sources (id, org_id, name, org_name) overriding system value values
  (1, 1, 'E2E Medicaid', 'E2E Transit One');

insert into public.passengers (id, uuid, org_id, home_address) overriding system value values
  (1, '00000000-0000-4000-8000-000000000021', 1, '10 Elm St, Springfield, IL 62701'),
  (2, '00000000-0000-4000-8000-000000000022', 1, '22 Oak Ave, Springfield, IL 62702');

-- Trips (dates relative to the day the stack is reset) --------------------------------------------
insert into public.trips (
  id, org_id, passenger_id, funding_source, driver_id, trip_number, unique_trip_number, trip_type, trip_way,
  trip_status, trip_date, trip_time_only, appointment_date, appointment_time_only, destination_name,
  pick_up_address, drop_off_address, pickup_latlong, drop_latlong, pick_up_otp, return_pick_up_otp, order_index
) overriding system value values
  -- driver 2, today: one-way scheduled
  (101, 1, 1, 1, 12, 'E2E-101', 'E2E-101', 'one', 'appt', 'pending', current_date, '09:00', current_date, '09:30', 'Springfield Clinic',
   '{"street":"10 Elm St","city":"Springfield","state":"IL","zipcode":"62701"}', '{"street":"800 Main St","city":"Springfield","state":"IL","zipcode":"62703"}',
   '39.7990,-89.6440', '39.8010,-89.6500', '4821', null, 1),
  -- driver 2, today: round trip, leg A (appointment) and leg B (return)
  (102, 1, 2, 1, 12, 'E2E-102A', 'E2E-102A', 'round', 'appt', 'pending', current_date, '11:00', current_date, '11:30', 'Dialysis Center',
   '{"street":"22 Oak Ave","city":"Springfield","state":"IL","zipcode":"62702"}', '{"street":"5 Health Way","city":"Springfield","state":"IL","zipcode":"62704"}',
   '39.7900,-89.6300', '39.7700,-89.6600', '1357', null, 2),
  (103, 1, 2, 1, 12, 'E2E-102B', 'E2E-102B', 'round', 'return', 'pending', current_date, '14:00', current_date, '14:00', 'Home',
   '{"street":"5 Health Way","city":"Springfield","state":"IL","zipcode":"62704"}', '{"street":"22 Oak Ave","city":"Springfield","state":"IL","zipcode":"62702"}',
   '39.7700,-89.6600', '39.7900,-89.6300', '2468', null, 3),
  -- driver 2, later
  (104, 1, 1, 1, 12, 'E2E-104', 'E2E-104', 'one', 'appt', 'pending', current_date + 2, '10:00', current_date + 2, '10:30', 'Eye Clinic',
   '{"street":"10 Elm St","city":"Springfield","state":"IL","zipcode":"62701"}', '{"street":"40 Vision Rd","city":"Springfield","state":"IL","zipcode":"62705"}',
   '39.7990,-89.6440', '39.8200,-89.6100', '9753', null, 1),
  -- driver 2, history (completed last week)
  (105, 1, 1, 1, 12, 'E2E-105', 'E2E-105', 'one', 'appt', 'completed', current_date - 7, '08:00', current_date - 7, '08:30', 'Springfield Clinic',
   '{"street":"10 Elm St","city":"Springfield","state":"IL","zipcode":"62701"}', '{"street":"800 Main St","city":"Springfield","state":"IL","zipcode":"62703"}',
   '39.7990,-89.6440', '39.8010,-89.6500', '1111', null, 1),
  (106, 1, 2, 1, 12, 'E2E-106', 'E2E-106', 'one', 'appt', 'completed', current_date - 6, '13:00', current_date - 6, '13:30', 'Dialysis Center',
   '{"street":"22 Oak Ave","city":"Springfield","state":"IL","zipcode":"62702"}', '{"street":"5 Health Way","city":"Springfield","state":"IL","zipcode":"62704"}',
   '39.7900,-89.6300', '39.7700,-89.6600', '2222', null, 1),
  -- open pool: declined by driver 2, unassigned
  (107, 1, 1, 1, null, 'E2E-107', 'E2E-107', 'one', 'appt', 'pending', current_date + 1, '15:00', current_date + 1, '15:30', 'Pharmacy',
   '{"street":"10 Elm St","city":"Springfield","state":"IL","zipcode":"62701"}', '{"street":"9 Pill Ln","city":"Springfield","state":"IL","zipcode":"62706"}',
   '39.7990,-89.6440', '39.7800,-89.6200', null, null, 1),
  -- org 2 trip (must never be visible to org 1)
  (201, 2, null, null, 13, 'E2E-201', 'E2E-201', 'one', 'appt', 'pending', current_date, '10:00', current_date, '10:30', 'Other Org Clinic',
   '{"street":"1 Far Rd","city":"Elsewhere","state":"TX","zipcode":"73301"}', '{"street":"2 Far Rd","city":"Elsewhere","state":"TX","zipcode":"73301"}',
   '30.2672,-97.7431', '30.2700,-97.7400', '5555', null, 1);

update public.trips set mileage = '{"pickup": {"milesCovered": 6.2, "miles": 6.2}, "return": {"milesCovered": 0, "miles": 0}}'::jsonb where id in (105, 106);

insert into public.trips_cancelled_by_users (id, org_id, trip_id, cancelled_by, reason, is_resolved) overriding system value values
  (1, 1, 107, 12, 'Vehicle issue', false);

-- Shift history -------------------------------------------------------------------------------------
insert into public.pull_in_out_history (id, org_id, driver_id, pull_type, odometer_reading, unique_identifier, time, lat_lon) overriding system value values
  (1, 1, 12, 'pullOut', '10010', 'e2e-12-out-1', (current_date - 1) + time '07:00', '39.7990,-89.6440'),
  (2, 1, 12, 'pullIn',  '10072', 'e2e-12-in-1',  (current_date - 1) + time '16:00', '39.7990,-89.6440');

-- Payments ------------------------------------------------------------------------------------------
-- Payment guard triggers allow settled lines only for the org admin, so act as the seeded admin here.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}', false);
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', false);
insert into public.payment_settings (id, org_id, currency, timezone, week_start, default_frequency) overriding system value values
  (1, 1, 'USD', 'America/Chicago', 1, 'weekly');

insert into public.payment_profiles (id, org_id, name, scope, base_fare, included_distance, per_unit_rate, minimum_fare) overriding system value values
  (1, 1, 'E2E Standard', 'default', 25, 5, 2.10, 25);

update public.payment_settings set default_profile_id = 1 where id = 1;

insert into public.payment_periods (id, org_id, label, frequency, period_start, period_end, status, trip_count, driver_count, total_gross, total_net, total_paid) overriding system value values
  (1, 1, 'E2E last week', 'weekly', current_date - 8, current_date - 2, 'approved', 2, 1, 54.94, 54.94, 27.52);

insert into public.payment_run_items (
  id, org_id, payment_period_id, trip_id, driver_id, profile_id, profile_name, profile_scope, trip_date, trip_type,
  distance_billed, distance_unit, base_amount, distance_amount, gross_amount, net_amount, is_paid, paid_amount, paid_at, payment_reference
) overriding system value values
  (1, 1, 1, 105, 12, 1, 'E2E Standard', 'default', current_date - 7, 'one', 6.2, 'mile', 25, 2.52, 27.52, 27.52, true, 27.52, now() - interval '1 day', 'E2E-TXN-0001'),
  (2, 1, 1, 106, 12, 1, 'E2E Standard', 'default', current_date - 6, 'one', 6.2, 'mile', 25, 2.42, 27.42, 27.42, false, 0, null, null);

select set_config('request.jwt.claims', '', false);
select set_config('request.jwt.claim.sub', '', false);

-- Documents: driver 2 has everything on file, driver 1 has nothing (onboarding) -----------------------
insert into public.driver_documents (org_id, driver_id, kind, storage_path, review_status) values
  (1, 12, 'profile_photo',        'orgs/1/drivers/12/profile_photo_e2e.png',        'verified'),
  (1, 12, 'driving_licence',      'orgs/1/drivers/12/driving_licence_e2e.png',      'submitted'),
  (1, 12, 'vehicle_registration', 'orgs/1/drivers/12/vehicle_registration_e2e.png', 'submitted');

insert into public.driver_vehicle_details (org_id, driver_id, registration_number, engine_number, model, insurance_policy_number, insurer, insurance_expiry, review_status) values
  (1, 12, 'E2E-0012', 'ENG-12', 'Ford Transit', 'POL-12', 'E2E Mutual', current_date + 300, 'submitted');

-- Keep identity sequences ahead of the explicit ids above.
do $$
declare t text;
begin
  foreach t in array array['org','users','desktop','drivers','vehicles','funding_sources','passengers','trips',
                           'trips_cancelled_by_users','pull_in_out_history','payment_settings','payment_profiles',
                           'payment_periods','payment_run_items'] loop
    execute format(
      'select setval(pg_get_serial_sequence(%L, %L), greatest((select coalesce(max(id), 0) from public.%I), 1) + 1000, false)',
      'public.' || t, 'id', t);
  end loop;
end $$;
