-- Rollback for 20261215000100_org_metrics_and_revenue_share.sql.
-- Drops the columns it added; any revenue-share profiles must be switched back to per_distance
-- (or deleted) first, or the portal will pay them by their per-unit rate.
alter table public.payment_profiles drop constraint if exists payment_profiles_revenue_share_needs_percent;
alter table public.payment_profiles drop constraint if exists payment_profiles_revenue_share_percent_check;
alter table public.payment_profiles drop constraint if exists payment_profiles_pay_model_check;
alter table public.payment_profiles drop column if exists revenue_share_percent;
alter table public.payment_profiles drop column if exists pay_model;
alter table public.payment_settings drop constraint if exists payment_settings_currency_supported;
alter table public.payment_settings drop column if exists distance_unit;
-- The per-mile rate columns are left at numeric(12,4): narrowing back to (10,2) would round stored rates.
