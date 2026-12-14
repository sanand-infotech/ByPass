-- ByPass operates in India: new rows default to Indian rupees, kilometres and India Standard Time.
--
-- Only column DEFAULTS change. Existing rows keep their values, and every column still accepts the
-- other currencies and units, so an organisation can still choose USD or miles in Settings.
-- Distances and per-distance rates stay stored in miles (see 20261215000100); km is a display unit.
--
-- Rollback: database/rollbacks/20261218000100_bypass_india_defaults.down.sql

begin;

alter table public.payment_settings alter column currency set default 'INR';
alter table public.payment_settings alter column distance_unit set default 'km';
alter table public.payment_settings alter column timezone set default 'Asia/Kolkata';

alter table public.payment_profiles alter column currency set default 'INR';
alter table public.payment_profiles alter column distance_unit set default 'km';

alter table public.payment_periods alter column currency set default 'INR';
alter table public.payment_run_items alter column currency set default 'INR';
alter table public.early_settlement_requests alter column currency set default 'INR';
alter table public.trip_payout_disputes alter column reported_currency set default 'INR';

commit;
