-- Rollback for supabase/migrations/20261212000200_driver_location_history.sql
-- Removes the trigger first, so driver status updates are untouched, then the history itself.
-- DESTRUCTIVE: deletes every recorded driver position. Run manually, only with approval, after a backup.
drop trigger if exists trg_drivers_record_location on public.drivers;
drop function if exists public.record_driver_location();
drop function if exists public.purge_driver_location_history(int);
drop table if exists public.driver_location_history;
