-- Driver payout methods (migration 20261211000400): validation, masking, column privileges, RLS, defaults.
begin;
create extension if not exists pgtap with schema extensions;
select plan(20);

create or replace function pg_temp.act_as(p_uuid text) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', p_uuid, 'role', 'authenticated')::text, true),
         set_config('request.jwt.claim.sub', p_uuid, true);
$$;
create or replace function pg_temp.act_as_postgres() returns void language sql as $$
  select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true),
         set_config('request.jwt.claim.sub', '', true);
$$;

-- ── Driver 2 (driver 12, org 1) ──────────────────────────────────────────────────────────────────
select pg_temp.act_as('00000000-0000-4000-8000-000000000012');

select lives_ok($$ insert into driver_payout_methods (org_id, driver_id, method_type, account_holder, routing_number, account_number, account_type, is_default)
                   values (1, 12, 'bank_account', 'E2E Driver Two', '011000015', '000123456789', 'checking', true) $$,
  'driver adds a bank account');
select is((select masked_detail from driver_payout_methods where driver_id = 12 and method_type = 'bank_account'),
  'Checking •••• 6789', 'bank account is masked');
select throws_ok($$ select account_number from driver_payout_methods where driver_id = 12 $$,
  '42501', null, 'driver cannot read the full account number back');
select throws_ok($$ insert into driver_payout_methods (org_id, driver_id, method_type, account_holder, routing_number, account_number, account_type)
                    values (1, 12, 'bank_account', 'E2E Driver Two', '123456789', '000123456789', 'checking') $$,
  '22023', null, 'invalid routing number is rejected');
select throws_ok($$ insert into driver_payout_methods (org_id, driver_id, method_type, payment_handle) values (1, 12, 'bank_account', 'x@y.z') $$,
  '23514', null, 'bank account needs bank fields');
select lives_ok($$ insert into driver_payout_methods (org_id, driver_id, method_type, payment_handle)
                   values (1, 12, 'zelle', 'driver2@example.test') $$, 'driver adds a Zelle handle');
select throws_ok($$ insert into driver_payout_methods (org_id, driver_id, method_type, payment_handle, is_default)
                    values (1, 12, 'paypal', 'driver2@example.test', true) $$,
  '23505', null, 'only one default at a time');
select lives_ok($$ select set_default_payout_method((select id from driver_payout_methods where driver_id = 12 and method_type = 'zelle')) $$,
  'driver switches the default');
select is((select method_type from driver_payout_methods where driver_id = 12 and is_default), 'zelle', 'default moved to Zelle');
select throws_ok($$ update driver_payout_methods set payment_handle = 'other@example.test' where driver_id = 12 and method_type = 'zelle' $$,
  '42501', null, 'payout details cannot be edited in place');
select throws_ok($$ insert into driver_payout_methods (org_id, driver_id, method_type, payment_handle) values (1, 11, 'venmo', 'someone') $$,
  '42501', null, 'driver cannot add a method for another driver');
select throws_ok($$ delete from driver_payout_methods where driver_id = 12 $$, '42501', null, 'API roles cannot hard-delete');
select lives_ok($$ select archive_payout_method((select id from driver_payout_methods where driver_id = 12 and method_type = 'zelle')) $$,
  'driver removes (archives) a method');
select is((select count(*) from driver_payout_methods where driver_id = 12 and is_default)::int, 0, 'archived default is cleared');
select throws_ok($$ select * from payout_method_full_details((select id from driver_payout_methods where driver_id = 12 and method_type = 'bank_account')) $$,
  '42501', null, 'driver cannot call the full-details function');

-- ── Other org ─────────────────────────────────────────────────────────────────────────────────────
select pg_temp.act_as('00000000-0000-4000-8000-000000000013');
select is((select count(*) from driver_payout_methods where driver_id = 12)::int, 0, 'another org cannot see payout methods');

-- ── Org admin (payment admin of org 1) ────────────────────────────────────────────────────────────
select pg_temp.act_as('00000000-0000-4000-8000-000000000001');
select is((select count(*) from driver_payout_methods where driver_id = 12)::int, 2, 'office sees the driver''s methods, archived included');
select is((select account_number from payout_method_full_details((select id from driver_payout_methods where driver_id = 12 and method_type = 'bank_account'))),
  '000123456789', 'payment admin reads full details to pay the driver');

-- ── Anonymous ─────────────────────────────────────────────────────────────────────────────────────
select pg_temp.act_as_postgres();
select set_config('role', 'anon', true);
select throws_ok($$ select masked_detail from driver_payout_methods $$, '42501', null, 'anon has no access');
select pg_temp.act_as_postgres();
select is((select count(*) from driver_payout_methods)::int, 2, 'rows stored (nothing hard-deleted)');

select * from finish();
rollback;
