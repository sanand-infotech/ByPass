-- Organization profile, per-feature staff access, and billing profiles per contractor source.
-- Rollback: database/rollbacks/20261217000100_org_profile_access_and_source_billing.down.sql
-- Idempotent: safe to re-run. Additive only: no existing column changes meaning, no data is rewritten.
--
-- 1. org: the owner's organization profile. time_zone becomes the org's single time zone (the portal
--    still falls back to payment_settings.timezone until it is set); city/region/country and coordinates
--    drive the Home page's local time and weather. Writable only by the owner (existing org_update policy).
-- 2. desktop.access: per-feature access for staff users, e.g. {"dispatch":"edit","billing":"view"}.
--    Levels are "none" | "view" | "edit". NULL keeps today's behaviour (derived from the full_* flags,
--    which the portal keeps in sync so the mobile/API paths that read them are unaffected).
-- 3. source_billing_profiles: one rate profile per contractor (funding) source. Every trip from that
--    source is priced by it on invoices, revenue reports and the Home revenue figure until the trip is
--    billed (billing freezes the amount onto the trip).

-- 1. Organization profile -------------------------------------------------------------------------------
alter table public.org add column if not exists time_zone text;
alter table public.org add column if not exists city text;
alter table public.org add column if not exists region text;
alter table public.org add column if not exists country text;
alter table public.org add column if not exists latitude double precision;
alter table public.org add column if not exists longitude double precision;
alter table public.org add column if not exists updated_at timestamptz;

do $$ begin
  alter table public.org add constraint org_latitude_range check (latitude is null or latitude between -90 and 90);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.org add constraint org_longitude_range check (longitude is null or longitude between -180 and 180);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.org add constraint org_time_zone_length check (time_zone is null or char_length(time_zone) between 1 and 64);
exception when duplicate_object then null; end $$;

-- 2. Per-feature staff access ---------------------------------------------------------------------------
alter table public.desktop add column if not exists access jsonb;

do $$ begin
  alter table public.desktop add constraint desktop_access_is_object
    check (access is null or jsonb_typeof(access) = 'object');
exception when duplicate_object then null; end $$;

-- 3. Billing profiles per contractor source ------------------------------------------------------------
create table if not exists public.source_billing_profiles (
  id bigint generated always as identity primary key,
  org_id bigint not null references public.org (id) on delete cascade,
  funding_source_id bigint not null references public.funding_sources (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  is_active boolean not null default true,
  -- Charged per leg (a round trip has two legs).
  base_fare numeric(12, 2) not null default 0 check (base_fare >= 0),
  per_mile_rate numeric(12, 4) not null default 0 check (per_mile_rate >= 0),
  included_miles numeric(10, 2) not null default 0 check (included_miles >= 0),
  minimum_fare numeric(12, 2) not null default 0 check (minimum_fare >= 0),
  wheelchair_surcharge numeric(12, 2) not null default 0 check (wheelchair_surcharge >= 0),
  stretcher_surcharge numeric(12, 2) not null default 0 check (stretcher_surcharge >= 0),
  extra_passenger_surcharge numeric(12, 2) not null default 0 check (extra_passenger_surcharge >= 0),
  -- true: the profile prices every trip from the source; false: a rate typed on a trip wins.
  override_trip_rates boolean not null default true,
  notes text check (notes is null or char_length(notes) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by bigint
);

create unique index if not exists source_billing_profiles_source_key
  on public.source_billing_profiles (org_id, funding_source_id);
create index if not exists source_billing_profiles_org_idx on public.source_billing_profiles (org_id);

alter table public.source_billing_profiles enable row level security;

drop policy if exists source_billing_profiles_select on public.source_billing_profiles;
create policy source_billing_profiles_select on public.source_billing_profiles for select to authenticated
  using (public.rls_is_org_staff(org_id));
drop policy if exists source_billing_profiles_insert on public.source_billing_profiles;
create policy source_billing_profiles_insert on public.source_billing_profiles for insert to authenticated
  with check (public.rls_is_org_staff(org_id));
drop policy if exists source_billing_profiles_update on public.source_billing_profiles;
create policy source_billing_profiles_update on public.source_billing_profiles for update to authenticated
  using (public.rls_is_org_staff(org_id)) with check (public.rls_is_org_staff(org_id));
drop policy if exists source_billing_profiles_delete on public.source_billing_profiles;
create policy source_billing_profiles_delete on public.source_billing_profiles for delete to authenticated
  using (public.rls_is_org_staff(org_id));

revoke all on table public.source_billing_profiles from anon;
grant select, insert, update, delete on table public.source_billing_profiles to authenticated;
grant all on table public.source_billing_profiles to service_role;
