-- Lets the portal's "Forgot password" screen check, before asking Supabase Auth to send a recovery code,
-- whether the email belongs to someone who can sign in to the portal (an active desktop user).
-- Rollback: database/rollbacks/20261213000600_portal_email_exists.down.sql
--
-- Supabase Auth answers "success" for unknown emails (to prevent account enumeration) but sends nothing,
-- so the portal said "a code is on its way" for addresses that have no account. Same approach as
-- driver_email_exists for the driver app: returns only a boolean, callable by anon because the screen
-- runs before sign-in. Idempotent: safe to re-run.
create or replace function public.portal_email_exists(p_email text)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1
    from public.users
    where lower(email) = lower(trim(p_email))
      and user_type = 'desktop'
      and coalesce(is_active, true)
  );
$$;

revoke all on function public.portal_email_exists(text) from public;
grant execute on function public.portal_email_exists(text) to anon, authenticated;
