-- Mobility module, part 2: shared rides, bookings, quotes, quick rides and parcels, offers, secrets,
-- positions and payments, with their access rules. Design: docs/mobility-design.md.
-- Rollback: database/rollbacks/20261225000200_mobility_trips.down.sql

create type mobility.ride_status as enum ('open', 'started', 'completed', 'cancelled');
create type mobility.booking_status as enum ('confirmed', 'picked_up', 'completed', 'no_show', 'cancelled');
create type mobility.party as enum ('passenger', 'pilot', 'admin', 'system');
create type mobility.request_kind as enum ('ride', 'parcel');
create type mobility.request_status as enum
  ('searching', 'accepted', 'arrived_pickup', 'in_progress', 'arrived_drop', 'completed', 'cancelled', 'expired');
create type mobility.offer_status as enum ('pending', 'accepted', 'rejected', 'expired', 'withdrawn');
create type mobility.parcel_size as enum ('small', 'medium', 'large');
create type mobility.pay_method as enum ('cash', 'upi_qr');
create type mobility.payment_status as enum ('due', 'collected', 'disputed', 'refunded', 'waived');
create type mobility.secret_kind as enum ('pickup_otp', 'drop_otp', 'tracking_token');

-- Shared (scheduled) rides ------------------------------------------------------------------------------
create table mobility.scheduled_rides (
  id bigint generated always as identity primary key,
  pilot_id uuid not null references mobility.accounts (id),
  vehicle_id bigint not null references mobility.pilot_vehicles (id),
  city_id smallint not null references mobility.cities (id),
  from_name text not null check (length(from_name) between 1 and 200),
  from_point extensions.geography(Point, 4326) not null,
  to_name text not null check (length(to_name) between 1 and 200),
  to_point extensions.geography(Point, 4326) not null,
  depart_at timestamptz not null,
  eta_at timestamptz not null,
  route_km numeric(7, 2) not null check (route_km > 0),
  route_min integer not null check (route_min > 0),
  route_polyline text,
  seats_total smallint not null check (seats_total between 1 and 8),
  seats_booked smallint not null default 0,
  price_per_seat_paise integer not null check (price_per_seat_paise >= 1000),
  notes text check (notes is null or length(notes) <= 300),
  status mobility.ride_status not null default 'open',
  cancel_reason text,
  started_at timestamptz,
  completed_at timestamptz,
  cancelled_at timestamptz,
  created_at timestamptz not null default now(),
  check (seats_booked between 0 and seats_total),
  check (eta_at > depart_at)
);
create index scheduled_rides_open_depart on mobility.scheduled_rides (depart_at) where status = 'open';
create index scheduled_rides_from on mobility.scheduled_rides using gist (from_point) where status = 'open';
create index scheduled_rides_to on mobility.scheduled_rides using gist (to_point) where status = 'open';
create index scheduled_rides_pilot on mobility.scheduled_rides (pilot_id);

create table mobility.ride_bookings (
  id bigint generated always as identity primary key,
  ride_id bigint not null references mobility.scheduled_rides (id),
  passenger_id uuid not null references mobility.accounts (id),
  seats smallint not null check (seats between 1 and 4),
  fare_paise integer not null check (fare_paise >= 0),
  payment_method mobility.pay_method not null default 'cash',
  status mobility.booking_status not null default 'confirmed',
  cancelled_by mobility.party,
  cancel_reason text,
  picked_up_at timestamptz,
  dropped_at timestamptz,
  cancelled_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index ride_bookings_one_active on mobility.ride_bookings (ride_id, passenger_id)
  where status in ('confirmed', 'picked_up');
create index ride_bookings_passenger on mobility.ride_bookings (passenger_id);

-- Quotes: written only by the portal server (service role) after it asks Ola Maps for the route. Requests
-- and published rides read their price from here, so a caller can never set their own fare.
create table mobility.fare_quotes (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references mobility.accounts (id) on delete cascade,
  service mobility.service_kind not null,
  city_id smallint not null references mobility.cities (id),
  pickup_name text not null,
  pickup_point extensions.geography(Point, 4326) not null,
  drop_name text not null,
  drop_point extensions.geography(Point, 4326) not null,
  route_km numeric(7, 2) not null check (route_km > 0),
  route_min integer not null check (route_min > 0),
  route_polyline text,
  -- ride/parcel: {"bike": {"fare_paise": 13200, "fare_rule_id": 4}, ...}; shared: {"cap_paise": .., "suggested_paise": ..}
  fares jsonb not null,
  parcel jsonb,
  expires_at timestamptz not null default now() + interval '5 minutes',
  used_at timestamptz,
  created_at timestamptz not null default now()
);
create index fare_quotes_account on mobility.fare_quotes (account_id, created_at desc);

-- Quick rides and parcels -------------------------------------------------------------------------------
create table mobility.ride_requests (
  id bigint generated always as identity primary key,
  kind mobility.request_kind not null,
  requester_id uuid not null references mobility.accounts (id),
  quote_id uuid references mobility.fare_quotes (id),
  city_id smallint not null references mobility.cities (id),
  vehicle_type mobility.vehicle_type not null,
  pickup_name text not null,
  pickup_point extensions.geography(Point, 4326) not null,
  drop_name text not null,
  drop_point extensions.geography(Point, 4326) not null,
  est_km numeric(7, 2) not null check (est_km > 0),
  est_min integer not null check (est_min > 0),
  fare_paise integer not null check (fare_paise >= 0),
  fare_rule_id bigint references mobility.fare_rules (id),
  wait_paise integer not null default 0 check (wait_paise >= 0),
  payment_method mobility.pay_method not null default 'cash',
  status mobility.request_status not null default 'searching',
  pilot_id uuid references mobility.accounts (id),
  vehicle_id bigint references mobility.pilot_vehicles (id),
  search_radius_m integer,
  search_started_at timestamptz not null default now(),
  accepted_at timestamptz,
  arrived_at timestamptz,
  started_at timestamptz,
  arrived_drop_at timestamptz,
  completed_at timestamptz,
  cancelled_at timestamptz,
  cancelled_by mobility.party,
  cancel_reason text,
  created_at timestamptz not null default now(),
  check ((status = 'searching' or status = 'expired' or (status = 'cancelled' and accepted_at is null)) or pilot_id is not null)
);
-- One open request per requester, one active request per pilot.
create unique index ride_requests_one_open_per_requester on mobility.ride_requests (requester_id)
  where status in ('searching', 'accepted', 'arrived_pickup', 'in_progress', 'arrived_drop');
create unique index ride_requests_one_active_per_pilot on mobility.ride_requests (pilot_id)
  where status in ('accepted', 'arrived_pickup', 'in_progress', 'arrived_drop');
create index ride_requests_searching on mobility.ride_requests (search_started_at) where status = 'searching';

create table mobility.request_offers (
  id bigint generated always as identity primary key,
  request_id bigint not null references mobility.ride_requests (id) on delete cascade,
  pilot_id uuid not null references mobility.accounts (id),
  batch smallint not null,
  distance_m integer not null,
  offered_at timestamptz not null default now(),
  expires_at timestamptz not null,
  status mobility.offer_status not null default 'pending',
  responded_at timestamptz,
  reject_reason text,
  unique (request_id, pilot_id)
);
create unique index request_offers_one_pending_per_pilot on mobility.request_offers (pilot_id) where status = 'pending';

create table mobility.parcel_details (
  request_id bigint primary key references mobility.ride_requests (id) on delete cascade,
  receiver_name text not null check (length(receiver_name) between 1 and 120),
  receiver_phone text not null check (receiver_phone ~ '^\+91[6-9][0-9]{9}$'),
  receiver_email text,
  size mobility.parcel_size not null,
  weight_kg numeric(5, 2) not null check (weight_kg > 0),
  contents text not null check (length(contents) between 1 and 200),
  notes text check (notes is null or length(notes) <= 300),
  pickup_photo_path text,
  delivery_photo_path text
);

-- Codes and tokens: hashes only, and no grant to signed-in users at all. A 4-digit code hash in a readable
-- row could be brute-forced offline in seconds.
create table mobility.trip_secrets (
  id bigint generated always as identity primary key,
  request_id bigint references mobility.ride_requests (id) on delete cascade,
  booking_id bigint references mobility.ride_bookings (id) on delete cascade,
  kind mobility.secret_kind not null,
  secret_hash text not null,
  attempts smallint not null default 0,
  resets smallint not null default 0,
  locked_at timestamptz,
  used_at timestamptz,
  created_at timestamptz not null default now(),
  check ((request_id is null) <> (booking_id is null))
);
create unique index trip_secrets_request_kind on mobility.trip_secrets (request_id, kind) where request_id is not null;
create unique index trip_secrets_booking_kind on mobility.trip_secrets (booking_id, kind) where booking_id is not null;

create table mobility.trip_positions (
  id bigint generated always as identity primary key,
  request_id bigint references mobility.ride_requests (id) on delete cascade,
  ride_id bigint references mobility.scheduled_rides (id) on delete cascade,
  pilot_id uuid not null references mobility.accounts (id),
  point extensions.geography(Point, 4326) not null,
  speed_kmh numeric(5, 1),
  heading smallint,
  recorded_at timestamptz not null default now(),
  check ((request_id is null) <> (ride_id is null))
);
create index trip_positions_request on mobility.trip_positions (request_id, recorded_at) where request_id is not null;
create index trip_positions_ride on mobility.trip_positions (ride_id, recorded_at) where ride_id is not null;
create index trip_positions_recorded on mobility.trip_positions (recorded_at);

create table mobility.payments (
  id bigint generated always as identity primary key,
  request_id bigint references mobility.ride_requests (id),
  booking_id bigint references mobility.ride_bookings (id),
  payer_id uuid not null references mobility.accounts (id),
  pilot_id uuid not null references mobility.accounts (id),
  amount_paise integer not null check (amount_paise >= 0),
  commission_paise integer not null default 0 check (commission_paise >= 0),
  method mobility.pay_method not null,
  status mobility.payment_status not null default 'due',
  collected_at timestamptz,
  collected_by uuid,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((request_id is null) <> (booking_id is null))
);
create unique index payments_request on mobility.payments (request_id) where request_id is not null;
create unique index payments_booking on mobility.payments (booking_id) where booking_id is not null;
create index payments_pilot on mobility.payments (pilot_id, created_at desc);
create index payments_payer on mobility.payments (payer_id, created_at desc);
create trigger payments_touch before update on mobility.payments for each row execute function mobility.touch_updated_at();

-- Party helpers -----------------------------------------------------------------------------------------
create function mobility.is_request_party(p_request_id bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from mobility.ride_requests r
    where r.id = p_request_id and (select auth.uid()) in (r.requester_id, r.pilot_id)
  );
$$;

-- The pilot of the ride, or a passenger with a booking on it.
create function mobility.is_ride_party(p_ride_id bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from mobility.scheduled_rides s where s.id = p_ride_id and s.pilot_id = (select auth.uid()))
      or exists (select 1 from mobility.ride_bookings b where b.ride_id = p_ride_id and b.passenger_id = (select auth.uid()));
$$;

-- Caller and p_other are (or were) on the same trip, or p_other has a public open ride. Used only to show a
-- name, photo and vehicle, never contact details.
create function mobility.shares_trip_with(p_other uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_other = (select auth.uid())
    or exists (
      select 1 from mobility.ride_requests r
      where r.pilot_id is not null
        and ((r.requester_id = (select auth.uid()) and r.pilot_id = p_other)
          or (r.pilot_id = (select auth.uid()) and r.requester_id = p_other))
    )
    or exists (
      select 1 from mobility.ride_bookings b join mobility.scheduled_rides s on s.id = b.ride_id
      where (b.passenger_id = (select auth.uid()) and s.pilot_id = p_other)
         or (s.pilot_id = (select auth.uid()) and b.passenger_id = p_other)
    )
    or exists (
      select 1 from mobility.scheduled_rides s
      where s.pilot_id = p_other and s.status = 'open' and s.depart_at > now()
    );
$$;

-- Live position of a pilot: only while the caller is on an active trip with them.
create function mobility.can_track_pilot(p_pilot uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from mobility.ride_requests r
    where r.pilot_id = p_pilot and r.requester_id = (select auth.uid())
      and r.status in ('accepted', 'arrived_pickup', 'in_progress', 'arrived_drop')
  ) or exists (
    select 1 from mobility.scheduled_rides s join mobility.ride_bookings b on b.ride_id = s.id
    where s.pilot_id = p_pilot and b.passenger_id = (select auth.uid())
      and s.status = 'started' and b.status in ('confirmed', 'picked_up')
  );
$$;

-- A trip's recorded track: its parties, while active and for 24 hours after it ends.
create function mobility.can_see_track(p_request_id bigint, p_ride_id bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select case
    when p_request_id is not null then exists (
      select 1 from mobility.ride_requests r
      where r.id = p_request_id and (select auth.uid()) in (r.requester_id, r.pilot_id)
        and coalesce(r.completed_at, r.cancelled_at, now()) > now() - interval '24 hours')
    else exists (
      select 1 from mobility.scheduled_rides s
      where s.id = p_ride_id and mobility.is_ride_party(s.id)
        and coalesce(s.completed_at, s.cancelled_at, now()) > now() - interval '24 hours')
  end;
$$;

-- Public subsets ----------------------------------------------------------------------------------------
-- Owner-rights views filtered by shares_trip_with(): another person's name and photo, and the vehicle,
-- never phone, email, documents or emergency contact.
create view mobility.account_public with (security_barrier = true) as
  select a.id, a.name, a.photo_path
  from mobility.accounts a
  where a.status = 'active' and mobility.shares_trip_with(a.id);

create view mobility.vehicle_public with (security_barrier = true) as
  select v.id, v.pilot_id, v.vehicle_type, v.make, v.model, v.colour, v.registration, v.seats
  from mobility.pilot_vehicles v
  where mobility.shares_trip_with(v.pilot_id);

-- Row level security ------------------------------------------------------------------------------------
alter table mobility.scheduled_rides enable row level security;
alter table mobility.ride_bookings enable row level security;
alter table mobility.fare_quotes enable row level security;
alter table mobility.ride_requests enable row level security;
alter table mobility.request_offers enable row level security;
alter table mobility.parcel_details enable row level security;
alter table mobility.trip_secrets enable row level security;
alter table mobility.trip_positions enable row level security;
alter table mobility.payments enable row level security;

create policy scheduled_rides_read on mobility.scheduled_rides for select to authenticated using (
  (status = 'open' and depart_at > now() and exists (
    select 1 from mobility.accounts a where a.id = (select auth.uid()) and a.status = 'active'))
  or pilot_id = (select auth.uid())
  or mobility.is_ride_party(id)
  or mobility.is_admin()
);
create policy ride_bookings_read on mobility.ride_bookings for select to authenticated using (
  passenger_id = (select auth.uid())
  or exists (select 1 from mobility.scheduled_rides s where s.id = ride_id and s.pilot_id = (select auth.uid()))
  or mobility.is_admin()
);
create policy fare_quotes_own on mobility.fare_quotes for select to authenticated
  using (account_id = (select auth.uid()) or mobility.is_admin());
create policy ride_requests_party on mobility.ride_requests for select to authenticated
  using ((select auth.uid()) in (requester_id, pilot_id) or mobility.is_admin());
create policy request_offers_own on mobility.request_offers for select to authenticated
  using (pilot_id = (select auth.uid()) or mobility.is_admin());
create policy parcel_details_party on mobility.parcel_details for select to authenticated
  using (mobility.is_request_party(request_id) or mobility.is_admin());
-- trip_secrets: no policy and no grant; only security-definer functions touch it.
create policy trip_positions_party on mobility.trip_positions for select to authenticated
  using (mobility.can_see_track(request_id, ride_id) or mobility.is_admin());
create policy payments_party on mobility.payments for select to authenticated
  using ((select auth.uid()) in (payer_id, pilot_id) or mobility.is_admin());

-- Pilots' vehicles and live position, now that trips exist.
create policy pilot_vehicles_party on mobility.pilot_vehicles for select to authenticated
  using (mobility.shares_trip_with(pilot_id));
create policy pilot_presence_tracking on mobility.pilot_presence for select to authenticated
  using (mobility.can_track_pilot(account_id));

grant select on mobility.scheduled_rides, mobility.ride_bookings, mobility.fare_quotes, mobility.ride_requests,
  mobility.request_offers, mobility.parcel_details, mobility.trip_positions, mobility.payments,
  mobility.account_public, mobility.vehicle_public to authenticated;

-- See part 1: revoke everything, grant back only what is meant to be callable.
revoke all on all functions in schema mobility from public, anon, authenticated;
revoke all on all tables in schema mobility from public, anon;
revoke all on mobility.trip_secrets from authenticated;
grant all on all tables in schema mobility to service_role;
grant all on all sequences in schema mobility to service_role;
grant execute on all functions in schema mobility to service_role;
grant execute on function mobility.is_admin(), mobility.is_trusted(), mobility.has_role(mobility.mobility_role),
  mobility.is_request_party(bigint), mobility.is_ride_party(bigint), mobility.shares_trip_with(uuid),
  mobility.can_track_pilot(uuid), mobility.can_see_track(bigint, bigint)
  to authenticated;
