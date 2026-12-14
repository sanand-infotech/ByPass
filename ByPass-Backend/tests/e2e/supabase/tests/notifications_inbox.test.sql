-- Database tests for 20261213000200_notifications_inbox (run: supabase test db --workdir tests/e2e).
begin;
-- Refuses to run anywhere except the throwaway e2e stack (tests/e2e/supabase/seed.sql). These tests hard-code the
-- seeded ids and write rows, so on a real project they would fail and could touch real data.
do $$
begin
  if not exists (select 1 from public.org where id = 1 and org_name = 'E2E Transit One')
     or not exists (select 1 from public.users where id = 21 and email = 'rider1@example.test') then
    raise exception 'Refusing to run: this is not the e2e seed database (run: tests/e2e/scripts/build-migrations.sh, then supabase test db --workdir tests/e2e)';
  end if;
end $$;
create extension if not exists pgtap with schema extensions;
select plan(13);
create or replace function pg_temp.act_as(p_uuid text) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', p_uuid, 'role', 'authenticated')::text, true),
         set_config('request.jwt.claim.sub', p_uuid, true);
$$;
create or replace function pg_temp.act_as_postgres() returns void language sql as $$
  select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
$$;
-- The edge function writes with the service role; postgres stands in for it here.
select pg_temp.act_as_postgres();
insert into notifications (id, org_id, user_id, trip_id, title, message) overriding system value values
  (1, 1, 21, 101, 'Driver En Route', 'Your driver is on the way.'),
  (2, 1, 21, null, 'Welcome', 'Thanks for joining.'),
  (3, 1, 22, 102, 'Driver En Route', 'Your driver is on the way.'),
  (4, 2, 13, 201, 'Trip Update', 'Other org.');
-- ── rider1 (user 21) ────────────────────────────────────────────────────────────────────────────────────
select pg_temp.act_as('00000000-0000-4000-8000-000000000021');
select is((select count(*) from notifications)::int, 2, 'passenger reads only their own notifications');
select is((select count(*) from notifications where user_id = 22)::int, 0, 'passenger cannot read another passenger''s notifications');
select lives_ok($$ update notifications set read_at = now() where id = 1 $$, 'passenger marks a notification read');
select throws_ok($$ update notifications set title = 'forged' where id = 1 $$, '42501', null,
  'passenger cannot edit the text of a notification');
select throws_ok($$ update notifications set user_id = 22 where id = 2 $$, '42501', null,
  'passenger cannot hand a notification to someone else');
select throws_ok($$ insert into notifications (org_id, user_id, title, message) values (1, 21, 'Self', 'Self-sent') $$, '42501', null,
  'passenger cannot create notifications');
select throws_ok($$ delete from notifications where id = 2 $$, '42501', null, 'passenger cannot delete notifications');
update notifications set read_at = now() where id = 3;
select pg_temp.act_as_postgres();
select is((select count(*) from notifications where id = 2)::int, 1, 'the notification is still there');
select isnt((select read_at from notifications where id = 1), null, 'the read mark was saved');
select is((select read_at from notifications where id = 3), null, 'passenger cannot mark another user''s notification read');
-- ── driver3 (org 2) ─────────────────────────────────────────────────────────────────────────────────────
select pg_temp.act_as('00000000-0000-4000-8000-000000000013');
select is((select count(*) from notifications)::int, 1, 'another org sees only its own notifications');
-- ── anonymous ───────────────────────────────────────────────────────────────────────────────────────────
select set_config('role', 'anon', true);
select throws_ok($$ select count(*) from notifications $$, '42501', null, 'anonymous users cannot read notifications');
select pg_temp.act_as_postgres();
select is((select count(*) from notifications)::int, 4, 'service role still sees everything');
select * from finish();
rollback;
