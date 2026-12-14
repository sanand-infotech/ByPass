-- Rollback for 20261213000200_notifications_inbox.sql
-- DESTRUCTIVE: deletes every stored notification. Run manually, only with approval, after a backup.
-- Roll back the trips_notifications edge function change first (it ignores a missing table, so order is safe either way).
begin;
drop table if exists public.notifications;
commit;
