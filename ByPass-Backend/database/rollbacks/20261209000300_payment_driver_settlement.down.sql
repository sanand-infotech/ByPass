-- Rollback for 20261209000300_payment_driver_settlement.sql
-- DESTRUCTIVE: deletes all early settlement requests. Run manually, only with approval,
-- after a backup. The comment set on trip_payout_disputes.reason is left as is (harmless).
begin;
drop trigger if exists trg_guard_early_settlement_overlap on public.early_settlement_requests;
drop table if exists public.early_settlement_requests;
drop function if exists public.guard_early_settlement_overlap();
drop policy if exists payment_driver_read_settings on public.payment_settings;
commit;
