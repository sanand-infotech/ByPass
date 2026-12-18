-- Rollback for 20261227000100_mobility_ride_search.sql. Nothing stores data here; safe to drop.
begin;
drop view if exists mobility.pilot_position;
drop view if exists mobility.ride_coords;
drop function if exists mobility.search_rides(double precision, double precision, double precision, double precision, date, smallint, integer);
commit;
