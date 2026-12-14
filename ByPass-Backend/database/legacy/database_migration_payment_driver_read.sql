-- =====================================================================
-- RouteMe - Payment Module: driver read access to their own profile
-- =====================================================================
-- database_migration_payment_security.sql enabled RLS on
-- public.payment_profiles with a single SELECT policy gated on
-- public.current_desktop_org_id(), which returns NULL for anyone whose
-- user_type is not 'desktop'. That was correct while the formula was
-- admin-only tooling, but the driver app now needs to show a driver the
-- rate they are actually paid on.
--
-- Without this migration a driver querying payment_profiles gets zero
-- rows -- not an error, just an empty list, which is easy to misread as
-- "the driver has no profile configured".
--
-- Rules enforced here:
--   * a driver may READ only ACTIVE profiles in their OWN org that target
--     them, one of their vehicles, or the org default
--   * nothing else changes. Writes stay org-admin-only, the desktop
--     SELECT policy is untouched, and no new policy is granted to
--     passengers or to other orgs.
--
-- SCOPE: payment_profiles only. No other payment_* table is exposed.
--
-- Idempotent: safe to re-run.
-- =====================================================================


-- ---------------------------------------------------------------------
-- Helper functions
-- ---------------------------------------------------------------------
-- SECURITY DEFINER for the same reason as the desktop helpers: the
-- policies must be able to read public.users / public.drivers /
-- public.vehicles through the caller's own JWT identity without being
-- subject to those tables' visibility.

create or replace function public.current_user_org_id()
returns bigint
language sql
stable
security definer
set search_path = public
as $$
  select u.org_id
  from public.users u
  where u.uuid = auth.uid()
    and u.is_active is not false
  limit 1;
$$;

-- The driver rows belonging to the signed-in user. drivers.uuid is a FK
-- to users.uuid (schema.sql:53), so this is the same link the app's
-- `users -> drivers` embed walks.
create or replace function public.current_user_driver_ids()
returns bigint[]
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(array_agg(d.id), '{}'::bigint[])
  from public.drivers d
  where d.uuid = auth.uid()
    and d.is_inactive is not true;
$$;

-- Vehicles currently assigned to the signed-in driver. vehicles.driver_id
-- is a FK to drivers.id (schema.sql:268).
create or replace function public.current_user_vehicle_ids()
returns bigint[]
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(array_agg(v.id), '{}'::bigint[])
  from public.vehicles v
  where v.driver_id = any(public.current_user_driver_ids())
    and v.in_active is not true;
$$;

revoke all on function public.current_user_org_id() from public;
revoke all on function public.current_user_driver_ids() from public;
revoke all on function public.current_user_vehicle_ids() from public;
grant execute on function public.current_user_org_id() to authenticated;
grant execute on function public.current_user_driver_ids() to authenticated;
grant execute on function public.current_user_vehicle_ids() to authenticated;


-- ---------------------------------------------------------------------
-- Policy: drivers read the profiles that apply to them
-- ---------------------------------------------------------------------
-- Permissive policies are OR'ed together, so this widens SELECT for
-- drivers only -- desktop users continue to match the existing
-- payment_select_own_org policy, and every other role still matches
-- nothing and so still reads nothing.
--
-- The `user_type = 'driver'` check is deliberate rather than relying on
-- the desktop policy failing: it documents the intent and it means a
-- passenger can never pick this policy up, even if the drivers row
-- lookup were ever loosened.
--
-- is_active is required so retired formulas do not leak into the app.
-- effective_from / effective_to are NOT filtered here: a scheduled rate
-- change is exactly the thing a driver needs to see in advance, so the
-- app buckets profiles into "applies now" and "starts later" instead.

drop policy if exists payment_driver_read_profiles on public.payment_profiles;

create policy payment_driver_read_profiles on public.payment_profiles
  for select to authenticated
  using (
    exists (
      select 1
      from public.users u
      where u.uuid = auth.uid()
        and u.user_type = 'driver'
        and u.is_active is not false
        and u.org_id = payment_profiles.org_id
    )
    and payment_profiles.is_active
    and (
      payment_profiles.scope = 'default'
      or (payment_profiles.scope = 'driver'
          and payment_profiles.driver_id = any(public.current_user_driver_ids()))
      or (payment_profiles.scope = 'vehicle'
          and payment_profiles.vehicle_id = any(public.current_user_vehicle_ids()))
    )
  );


-- ---------------------------------------------------------------------
-- Sanity checks (read-only; run after applying)
-- ---------------------------------------------------------------------
-- Expect the driver policy to join the existing one:
--   select tablename, policyname, cmd, roles
--   from pg_policies where tablename = 'payment_profiles' order by policyname;
--
-- As a signed-in driver, expect only their own org's active profiles:
--   select id, name, scope, driver_id, vehicle_id, effective_from, effective_to
--   from public.payment_profiles order by scope, priority;
--
-- As a passenger, expect zero rows, and as a desktop user expect the
-- whole org as before.