-- Lets the driver app check, before asking Supabase Auth to send a password
-- reset OTP, whether the email belongs to an active driver account.
--
-- Supabase Auth deliberately answers "success" for unknown emails (to prevent
-- account enumeration) but sends nothing, so the app showed "OTP sent" for
-- addresses that are not registered. This returns only a boolean and is
-- callable by anon because the reset screen runs before sign-in.
create or replace function public.driver_email_exists(p_email text)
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
      and user_type = 'driver'
      and coalesce(is_active, true)
  );
$$;

revoke all on function public.driver_email_exists(text) from public;
grant execute on function public.driver_email_exists(text) to anon, authenticated;
