-- Fix public.update_trip_route: it failed on every call.
--
-- trips.route is jsonb[] (an array of jsonb points), but the function treated it as a
-- single jsonb value: COALESCE(route, '[]'::jsonb) raised 42804 "COALESCE types jsonb[]
-- and jsonb cannot be matched". Found by `supabase db lint`.
--
-- Same name, arguments and return type, so existing grants stay. The new body appends one
-- {lat, lon} point to the array. No app calls this today (no trip has a route saved), so
-- the anonymous role loses access: only signed-in users and the service role keep it.

CREATE OR REPLACE FUNCTION public.update_trip_route(p_trip_id integer, p_lat double precision, p_lon double precision)
RETURNS void
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF p_trip_id > 0 THEN
    UPDATE public.trips
    SET route = COALESCE(route, '{}'::jsonb[]) || jsonb_build_object('lat', p_lat, 'lon', p_lon)
    WHERE id = p_trip_id;
  END IF;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.update_trip_route(integer, double precision, double precision) FROM anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_trip_route(integer, double precision, double precision) TO authenticated, service_role;
