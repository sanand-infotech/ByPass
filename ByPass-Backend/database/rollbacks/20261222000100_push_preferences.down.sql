-- Rollback for 20261222000100_push_preferences.sql. Drops the saved push settings and user mutes.
-- The portal falls back to defaults (every category sent, trip assignments locked).
begin;
drop table if exists public.user_push_preferences;
drop table if exists public.org_push_settings;
commit;
