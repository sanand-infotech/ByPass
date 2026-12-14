-- Org-wide metrics (distance unit + currency) and a revenue-share pay model for drivers.
-- Rollback: database/rollbacks/20261215000100_org_metrics_and_revenue_share.down.sql
--
-- Additive only: new columns with defaults that keep today's behaviour (miles, per-distance pay),
-- constraints that every existing row already satisfies, and two per-mile rate columns widened from
-- 2 to 4 decimals (a widening cast: every stored value is kept exactly). No data is changed.
--
-- Conventions (the portal relies on these):
--   * Distances are stored in miles everywhere (trips.mileage, funding_sources.per_mile_rate,
--     dispatch default_per_mile_rate). payment_settings.distance_unit only changes how they are
--     shown and entered; the portal converts at the edges (1 mi = 1.609344 km).
--   * Money is stored as plain numbers in the org's currency. Changing payment_settings.currency
--     relabels amounts; it does not convert them with an exchange rate.
-- Idempotent: safe to re-run.

-- 1. How the org shows distances.
alter table public.payment_settings
  add column if not exists distance_unit public.payment_distance_unit not null default 'mile';

comment on column public.payment_settings.distance_unit is
  'Display/entry unit for distances across the portal and apps (mile | km). Stored values stay in miles.';

-- 2. Only the four supported currencies.
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'payment_settings_currency_supported'
      and conrelid = 'public.payment_settings'::regclass
  ) then
    alter table public.payment_settings
      add constraint payment_settings_currency_supported
      check (currency in ('USD', 'EUR', 'INR', 'GBP'));
  end if;
end $$;

-- 3. Driver pay model: a rate per distance (today's behaviour) or a share of the trip's revenue.
alter table public.payment_profiles
  add column if not exists pay_model text not null default 'per_distance',
  add column if not exists revenue_share_percent numeric(5, 2);

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'payment_profiles_pay_model_check'
      and conrelid = 'public.payment_profiles'::regclass
  ) then
    alter table public.payment_profiles
      add constraint payment_profiles_pay_model_check
      check (pay_model in ('per_distance', 'revenue_share'));
  end if;
  if not exists (
    select 1 from pg_constraint
    where conname = 'payment_profiles_revenue_share_percent_check'
      and conrelid = 'public.payment_profiles'::regclass
  ) then
    alter table public.payment_profiles
      add constraint payment_profiles_revenue_share_percent_check
      check (
        revenue_share_percent is null
        or (revenue_share_percent >= 0 and revenue_share_percent <= 100)
      );
  end if;
  if not exists (
    select 1 from pg_constraint
    where conname = 'payment_profiles_revenue_share_needs_percent'
      and conrelid = 'public.payment_profiles'::regclass
  ) then
    alter table public.payment_profiles
      add constraint payment_profiles_revenue_share_needs_percent
      check (pay_model <> 'revenue_share' or revenue_share_percent is not null);
  end if;
end $$;

comment on column public.payment_profiles.pay_model is
  'per_distance: base + per_unit_rate x distance (+ time, waits, surcharges). revenue_share: revenue_share_percent of the trip revenue.';
comment on column public.payment_profiles.revenue_share_percent is
  'Driver share of trip revenue (0-100) when pay_model = revenue_share.';

-- 4. Per-mile rates entered per kilometre convert to fractions of a cent per mile: keep 4 decimals
--    so a km rate round-trips (e.g. 1.25/km = 2.0117/mi). Widening only; no view depends on these.
alter table public.funding_sources
  alter column per_mile_rate type numeric(12, 4);

do $$
begin
  if to_regclass('public.dispatch_settings') is not null then
    alter table public.dispatch_settings
      alter column default_per_mile_rate type numeric(12, 4);
  end if;
end $$;
