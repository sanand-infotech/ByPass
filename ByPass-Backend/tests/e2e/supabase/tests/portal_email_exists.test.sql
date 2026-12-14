-- Database tests for 20261213000600_portal_email_exists (run: supabase test db --workdir tests/e2e).
begin;
-- Refuses to run anywhere except the throwaway e2e stack (tests/e2e/supabase/seed.sql).
do $$
begin
  if not exists (select 1 from public.org where id = 1 and org_name = 'E2E Transit One')
     or not exists (select 1 from public.users where email = 'admin@example.test' and user_type = 'desktop') then
    raise exception 'Refusing to run: this is not the e2e seed database (run: tests/e2e/scripts/build-migrations.sh, then supabase test db --workdir tests/e2e)';
  end if;
end $$;
create extension if not exists pgtap with schema extensions;
select plan(7);

-- The forgot-password screen runs before sign-in, so anon calls it.
select set_config('role', 'anon', true);
select ok(public.portal_email_exists('admin@example.test'), 'an active desktop user has a portal login');
select ok(public.portal_email_exists('  ADMIN@Example.TEST '), 'case and surrounding spaces are ignored');
select ok(not public.portal_email_exists('driver2@example.test'), 'a driver has no portal login');
select ok(not public.portal_email_exists('rider1@example.test'), 'a passenger has no portal login');
select ok(not public.portal_email_exists('nobody@example.test'), 'an unknown email has no portal login');
select ok(not public.portal_email_exists(''), 'an empty email has no portal login');

select set_config('role', 'postgres', true);
update public.users set is_active = false where email = 'admin@example.test';
select set_config('role', 'anon', true);
select ok(not public.portal_email_exists('admin@example.test'), 'an inactive desktop user has no portal login');

select * from finish();
rollback;
