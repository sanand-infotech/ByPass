-- Rollback of 20261221000100_fix_update_trip_route: restores the original (broken) body and the anon grant.
-- The original raised 42804 on every call (trips.route is jsonb[], not jsonb), so rolling back only
-- returns to the previous state; nothing calls this function today.

CREATE OR REPLACE FUNCTION public.update_trip_route(p_trip_id integer, p_lat double precision, p_lon double precision)
RETURNS void
LANGUAGE plpgsql
AS $$
BEGIN
  -- If trip_id is greater than 0, update the route for the trip
  IF p_trip_id > 0 THEN
    UPDATE trips
    SET route = COALESCE(route, '[]'::jsonb) || jsonb_build_array(jsonb_build_object('lat', p_lat, 'lon', p_lon))
    WHERE id = p_trip_id;
  END IF;
END;
$$;

GRANT EXECUTE ON FUNCTION public.update_trip_route(integer, double precision, double precision) TO anon, authenticated, service_role;
