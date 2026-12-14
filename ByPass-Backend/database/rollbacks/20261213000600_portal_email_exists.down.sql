-- Rollback for 20261213000600_portal_email_exists.sql.
drop function if exists public.portal_email_exists(text);
