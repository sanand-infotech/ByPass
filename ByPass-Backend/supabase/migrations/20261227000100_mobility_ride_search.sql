-- Mobility module, part 6: shared-ride search and readable coordinates. Additive only: one function and two
-- views. All three run with the CALLER's rights (security invoker), so the RLS rules of part 2 still decide
-- what anyone sees. Design: docs/mobility-design.md (sections 5, 9 and 10).
-- Rollback: database/rollbacks/20261227000100_mobility_ride_search.down.sql

-- Open rides that leave near the passenger's start and arrive near their destination on a given day (in the
-- city's time zone), with enough free seats. Nearest-first is not needed: results are ordered by departure.
create function mobility.search_rides(
  p_from_lat double precision, p_from_lng double precision, p_to_lat double precision, p_to_lng double precision,
  p_date date, p_seats smallint default 1, p_radius_m integer default 5000
) returns table (
  id bigint, pilot_id uuid, vehicle_id bigint, from_name text, from_lat double precision, from_lng double precision,
  to_name text, to_lat double precision, to_lng double precision, depart_at timestamptz, eta_at timestamptz,
  route_km numeric, route_min integer, seats_left integer, price_per_seat_paise integer, notes text,
  from_distance_m integer, to_distance_m integer
) language sql stable security invoker set search_path = '' as $$
  with q as (
    select extensions.st_setsrid(extensions.st_makepoint(p_from_lng, p_from_lat), 4326)::extensions.geography as a,
           extensions.st_setsrid(extensions.st_makepoint(p_to_lng, p_to_lat), 4326)::extensions.geography as b,
           least(greatest(coalesce(p_radius_m, 5000), 500), 20000) as r
  )
  select s.id, s.pilot_id, s.vehicle_id,
         s.from_name, extensions.st_y(s.from_point::extensions.geometry), extensions.st_x(s.from_point::extensions.geometry),
         s.to_name, extensions.st_y(s.to_point::extensions.geometry), extensions.st_x(s.to_point::extensions.geometry),
         s.depart_at, s.eta_at, s.route_km, s.route_min, (s.seats_total - s.seats_booked)::integer,
         s.price_per_seat_paise, s.notes,
         extensions.st_distance(s.from_point, q.a)::integer, extensions.st_distance(s.to_point, q.b)::integer
  from mobility.scheduled_rides s
  join mobility.cities c on c.id = s.city_id
  cross join q
  where s.status = 'open'
    and s.depart_at > now()
    and (s.depart_at at time zone c.timezone)::date = p_date
    and s.seats_total - s.seats_booked >= greatest(coalesce(p_seats, 1), 1)
    and s.pilot_id <> (select auth.uid())
    and extensions.st_dwithin(s.from_point, q.a, q.r)
    and extensions.st_dwithin(s.to_point, q.b, q.r)
  order by s.depart_at
  limit 50;
$$;

-- Ride ends as numbers, for ride cards and maps (PostgREST returns geography as hex otherwise).
create view mobility.ride_coords with (security_invoker = true) as
  select s.id,
         extensions.st_y(s.from_point::extensions.geometry) as from_lat,
         extensions.st_x(s.from_point::extensions.geometry) as from_lng,
         extensions.st_y(s.to_point::extensions.geometry) as to_lat,
         extensions.st_x(s.to_point::extensions.geometry) as to_lng
  from mobility.scheduled_rides s;

-- A pilot's live position as numbers. pilot_presence's RLS (part 2) only lets a passenger see it while they're
-- on a started ride with that pilot, and the pilot see their own.
create view mobility.pilot_position with (security_invoker = true) as
  select p.account_id,
         p.state,
         extensions.st_y(p.point::extensions.geometry) as lat,
         extensions.st_x(p.point::extensions.geometry) as lng,
         p.heading,
         p.speed_kmh,
         p.updated_at
  from mobility.pilot_presence p
  where p.point is not null;

revoke all on function mobility.search_rides(double precision, double precision, double precision, double precision, date, smallint, integer)
  from public, anon;
grant execute on function mobility.search_rides(double precision, double precision, double precision, double precision, date, smallint, integer)
  to authenticated, service_role;
revoke all on mobility.ride_coords, mobility.pilot_position from public, anon;
grant select on mobility.ride_coords, mobility.pilot_position to authenticated, service_role;
