-- Restores the original US defaults changed by 20261218000100_bypass_india_defaults.sql.
begin;
alter table public.payment_settings alter column currency set default 'USD';
alter table public.payment_settings alter column distance_unit set default 'mile';
alter table public.payment_settings alter column timezone set default 'UTC';
alter table public.payment_profiles alter column currency set default 'USD';
alter table public.payment_profiles alter column distance_unit set default 'mile';
alter table public.payment_periods alter column currency set default 'USD';
alter table public.payment_run_items alter column currency set default 'USD';
alter table public.early_settlement_requests alter column currency set default 'USD';
alter table public.trip_payout_disputes alter column reported_currency set default 'USD';
commit;
