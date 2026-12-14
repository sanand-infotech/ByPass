-- =====================================================================
-- RouteMe - repair trips that lost their recorded distance
-- =====================================================================
-- BUG (fixed in the driver app, this file repairs the damage):
--   TripPage.closeTrip wrote `mileage.*.miles_covered` only when
--   `isAppointmentPhase` or `isReturnPhase` was true, and both require
--   `trip_type = 'round'`. Completing a ONE-WAY trip therefore took the
--   "keep the existing value" branch and wrote 0, and left
--   `actual_time.*.drop` null.
--
--   The driver app measured the route correctly the whole time and even
--   displayed it - 4.01 miles on trip #664 - it just never persisted it.
--   The payout engine then billed base fare only.
--
-- WHAT THIS RECOVERS:
--   The distance the driver actually drove, recomputed from the
--   `trip_routes` breadcrumb trail using the same Haversine the app used
--   (great-circle, 6371 km radius), converted to miles at 0.621371192.
--
-- WHAT IT DELIBERATELY DOES NOT TOUCH:
--   * round trips - the trail holds both legs under one trip_id with no
--     reliable marker for where the outbound ends, so splitting it would be
--     a guess. They are listed by the query below for manual review.
--   * trips that already have a non-zero miles_covered
--   * trips with no usable trail
--   * `actual_time.*.drop` - reconstructed from a receipt timestamp that no
--     longer exists. That stays null; the payment engine treats it as zero
--     loaded minutes, which is the correct conservative reading of a trip
--     with no recorded end time.
--
-- Idempotent: safe to re-run. Re-running recomputes the same values.
-- =====================================================================


-- ---------------------------------------------------------------------
-- 1. Diagnostic — run this first and read the rows before applying
-- ---------------------------------------------------------------------
-- Shows completed trips with no recorded distance, what their trail adds
-- up to, and whether they are in scope for the repair.
--
--   select
--     t.id                                        as trip_id,
--     t.trip_number,
--     t.trip_type,
--     t.trip_status,
--     t.org_id,
--     t.driver_id,
--     t.mileage -> 'pickup' ->> 'miles_covered'    as pickup_miles_covered,
--     t.actual_time -> 'pickup' ->> 'drop'         as pickup_drop_at,
--     count(r.id)                                 as trail_points,
--     round((
--       coalesce(sum(
--         2 * 6371 * asin(sqrt(
--           power(sin(radians(
--             split_part(r.lat_lon, ',', 1)::double precision
--             - lag(split_part(r.lat_lon, ',', 1)::double precision)
                 over (partition by r.trip_id order by r.created_at)
           ) / 2), 2)
           + cos(radians(lag(split_part(r.lat_lon, ',', 1)::double precision)
                 over (partition by r.trip_id order by r.created_at)))
           * cos(radians(split_part(r.lat_lon, ',', 1)::double precision))
           * power(sin(radians(
             split_part(r.lat_lon, ',', 2)::double precision
             - lag(split_part(r.lat_lon, ',', 2)::double precision)
                 over (partition by r.trip_id order by r.created_at)
           ) / 2), 2)
         ))
       ) filter (where r.created_at is not null), 0)
     )::numeric, 2)                                as trail_km
--   round((coalesce(sum(
--         2 * 6371 * asin(sqrt(
--           power(sin(radians(
--             split_part(r.lat_lon, ',', 1)::double precision
--             - lag(split_part(r.lat_lon, ',', 1)::double precision)
                 over (partition by r.trip_id order by r.created_at)
--           ) / 2), 2)
--           + cos(radians(lag(split_part(r.lat_lon, ',', 1)::double precision)
--                 over (partition by r.trip_id order by r.created_at)))
--           * cos(radians(split_part(r.lat_lon, ',', 1)::double precision))
--           * power(sin(radians(
--             split_part(r.lat_lon, ',', 2)::double precision
--             - lag(split_part(r.lat_lon, ',', 2)::double precision)
--                 over (partition by r.trip_id order by r.created_at)
--           ) / 2), 2)
--         ))
--       ) filter (where r.created_at is not null), 0) * 0.621371192)::numeric, 2)
--                                                          as trail_miles
--   from public.trips t
--   left join public.trip_routes r on r.trip_id = t.id
--   where coalesce((t.mileage -> 'pickup' ->> 'miles_covered')::numeric, 0) = 0
--     and coalesce((t.mileage -> 'return' ->> 'miles_covered')::numeric, 0) = 0
--     and t.trip_status <> 'cancelled'
--   group by t.id, t.trip_number, t.trip_type, t.trip_status, t.org_id,
--            t.driver_id, t.mileage, t.actual_time
--   having count(r.id) > 1
--   order by t.trip_date desc;


-- ---------------------------------------------------------------------
-- 2. Repair
-- ---------------------------------------------------------------------
-- Restores `mileage.pickup.miles_covered` for one-way trips that have a
-- usable trail and recorded nothing. Round trips are excluded, so a partial
-- or ambiguous recovery can never overwrite a real figure.

with points as (
  select
    r.trip_id,
    r.created_at,
    split_part(r.lat_lon, ',', 1)::double precision as lat,
    split_part(r.lat_lon, ',', 2)::double precision as lon,
    row_number() over (partition by r.trip_id order by r.created_at, r.id) as rn
  from public.trip_routes r
  where r.trip_id is not null
    and r.lat_lon is not null
    -- Drop the 0,0 placeholder the app writes when a fix is unusable.
    and split_part(r.lat_lon, ',', 1) ~ '^-?[0-9]+(\.[0-9]+)?$'
    and split_part(r.lat_lon, ',', 2) ~ '^-?[0-9]+(\.[0-9]+)?$'
    and not (
      split_part(r.lat_lon, ',', 1)::double precision = 0
      and split_part(r.lat_lon, ',', 2)::double precision = 0
    )
),
ordered as (
  select
    trip_id,
    rn,
    lat,
    lon,
    lag(lat) over (partition by trip_id order by rn) as prev_lat,
    lag(lon) over (partition by trip_id order by rn) as prev_lon
  from points
),
segments as (
  select
    trip_id,
    case when rn > 1 then
      2 * 6371 * asin(sqrt(
        power(sin(radians(lat - prev_lat) / 2), 2)
        + cos(radians(prev_lat))
          * cos(radians(lat))
          * power(sin(radians(lon - prev_lon) / 2), 2)
      ))
    else 0 end as km
  from ordered
),
recovered as (
  select trip_id, sum(km) as total_km
  from segments
  group by trip_id
  -- A single breadcrumb cannot describe a driven route. Require real
  -- movement so a stray point never invents a payout.
  having count(*) > 1 and sum(km) > 0.05
),
candidates as (
  select
    t.id as trip_id,
    -- Same conversion the driver app used to render the route preview, so
    -- the repaired figure equals the number the driver was shown.
    round((rec.total_km * 0.621371192)::numeric, 4) as miles
  from public.trips t
  join recovered rec on rec.trip_id = t.id
  where coalesce(t.trip_type, '') <> 'round'
    and t.trip_status <> 'cancelled'
    and coalesce((t.mileage -> 'pickup' ->> 'miles_covered')::numeric, 0) = 0
    and coalesce((t.mileage -> 'return' ->> 'miles_covered')::numeric, 0) = 0
),
patched as (
  update public.trips t
     set mileage = jsonb_set(
           t.mileage,
           '{pickup,miles_covered}',
           to_jsonb(c.miles),
           true
         ),
         updated_at = now()
    from candidates c
   where t.id = c.trip_id
  returning t.id, c.miles
)
select id as repaired_trip_id, miles as miles_recovered from patched
order by id;


-- ---------------------------------------------------------------------
-- 3. Regenerate the affected pay periods afterwards
-- ---------------------------------------------------------------------
-- The repaired distance is only worth anything once the period is
-- recalculated. In the admin console: Payment Reports -> select the period
-- -> Regenerate.
--
-- Any trip already marked paid will show as "dropped after paid" instead of
-- being rewritten, because settlement is protected by
-- guard_payment_settlement_columns. Those need a manual adjustment from
-- Driver Earnings, not a regeneration. Find them with:
--
--   select r.trip_id, r.net_amount, r.is_paid
--   from public.payment_run_items r
--   where r.is_paid
--     and r.trip_id in (<your repaired trip ids>);