-- Rollback for 20261212000100_pull_in_out_vehicle_odometer.sql
-- DESTRUCTIVE: drops the vehicle link of every pull record. Run manually, only with approval,
-- after taking a backup (see docs/08-migrations-and-rollback.md).
drop index if exists public.uq_pull_in_out_history_event;
drop index if exists public.idx_pull_in_out_history_vehicle_time;
alter table public.pull_in_out_history drop column if exists vehicle_id;
drop function if exists public.vehicle_odometer_neighbours(bigint, timestamptz);
drop function if exists public.vehicle_odometer_history(bigint, int);
