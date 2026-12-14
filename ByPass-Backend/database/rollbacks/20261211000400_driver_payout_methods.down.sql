-- Rollback for supabase/migrations/20261211000400_driver_payout_methods.sql.
-- WARNING: drops the table and every saved payout method. Export it first if it holds real data.
begin;
drop function if exists public.payout_method_full_details(uuid);
drop function if exists public.archive_payout_method(uuid);
drop function if exists public.set_default_payout_method(uuid);
drop table if exists public.driver_payout_methods;
drop function if exists public.guard_driver_payout_method();
drop function if exists public.payout_routing_number_valid(text);
commit;
