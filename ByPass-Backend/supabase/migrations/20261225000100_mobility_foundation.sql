-- Mobility module, part 1: extensions, the `mobility` schema, enums, reference tables, accounts and pilots.
-- Additive only: nothing in `public` is changed. Design: docs/mobility-design.md.
-- Rollback: database/rollbacks/20261225000100_mobility_foundation.down.sql

create extension if not exists postgis with schema extensions;
create extension if not exists pg_cron with schema pg_catalog;

create schema if not exists mobility;
comment on schema mobility is 'Pilots, passengers, shared rides, quick rides and parcels. Separate from the org product.';

-- No access unless granted below. Writes go through security-definer functions; reads are filtered by RLS.
revoke all on schema mobility from public, anon;
grant usage on schema mobility to authenticated, service_role;
alter default privileges for role postgres in schema mobility revoke all on tables from public, anon, authenticated;
alter default privileges for role postgres in schema mobility revoke all on sequences from public, anon, authenticated;
alter default privileges for role postgres in schema mobility grant all on tables to service_role;
alter default privileges for role postgres in schema mobility grant all on sequences to service_role;
alter default privileges for role postgres in schema mobility grant execute on functions to service_role;

-- Enums -------------------------------------------------------------------------------------------------
create type mobility.account_status as enum ('active', 'suspended', 'deleted');
create type mobility.mobility_role as enum ('pilot', 'passenger');
create type mobility.role_status as enum ('pending', 'active', 'suspended');
create type mobility.place_label as enum ('home', 'work', 'other');
create type mobility.vehicle_type as enum ('bike', 'auto', 'car');
create type mobility.service_kind as enum ('ride', 'parcel', 'shared');
create type mobility.verification_status as enum ('draft', 'submitted', 'approved', 'rejected');
create type mobility.review_status as enum ('pending', 'approved', 'rejected');
create type mobility.document_kind as enum ('driving_licence', 'vehicle_rc', 'insurance', 'photo');
create type mobility.presence_state as enum ('offline', 'online', 'on_trip');
create type mobility.actor_kind as enum ('account', 'admin', 'system');

-- Reference data ----------------------------------------------------------------------------------------
create table mobility.cities (
  id smallint generated always as identity primary key,
  name text not null,
  state text not null,
  timezone text not null default 'Asia/Kolkata',
  center extensions.geography(Point, 4326) not null,
  service_area extensions.geography(Polygon, 4326),
  active boolean not null default false,
  created_at timestamptz not null default now(),
  unique (name, state)
);

create table mobility.fare_rules (
  id bigint generated always as identity primary key,
  city_id smallint not null references mobility.cities (id),
  vehicle_type mobility.vehicle_type not null,
  service mobility.service_kind not null,
  base_paise integer not null default 0 check (base_paise >= 0),
  per_km_paise integer not null default 0 check (per_km_paise >= 0),
  per_min_paise integer not null default 0 check (per_min_paise >= 0),
  minimum_paise integer not null default 0 check (minimum_paise >= 0),
  free_wait_min integer not null default 3 check (free_wait_min >= 0),
  wait_per_min_paise integer not null default 0 check (wait_per_min_paise >= 0),
  parcel_medium_paise integer not null default 0 check (parcel_medium_paise >= 0),
  parcel_large_paise integer not null default 0 check (parcel_large_paise >= 0),
  parcel_max_kg numeric(5, 2) check (parcel_max_kg > 0),
  shared_max_per_km_paise integer check (shared_max_per_km_paise > 0),
  commission_pct numeric(5, 2) not null default 0 check (commission_pct between 0 and 100),
  active boolean not null default false,
  created_by uuid,
  created_at timestamptz not null default now()
);
-- One active rule per city, vehicle and service. Editing creates a new row, so old trips keep their rule.
create unique index fare_rules_one_active on mobility.fare_rules (city_id, vehicle_type, service) where active;

create table mobility.dispatch_settings (
  city_id smallint primary key references mobility.cities (id),
  first_radius_m integer not null default 3000 check (first_radius_m > 0),
  radius_step_m integer not null default 1500 check (radius_step_m >= 0),
  max_radius_m integer not null default 6000,
  batch_size integer not null default 3 check (batch_size between 1 and 20),
  offer_seconds integer not null default 20 check (offer_seconds between 5 and 120),
  search_seconds integer not null default 120 check (search_seconds between 30 and 900),
  ping_online_s integer not null default 10 check (ping_online_s between 3 and 120),
  ping_on_trip_s integer not null default 5 check (ping_on_trip_s between 3 and 60),
  stale_after_s integer not null default 30 check (stale_after_s between 10 and 600),
  arrive_radius_m integer not null default 150 check (arrive_radius_m between 20 and 2000),
  wait_no_show_min integer not null default 5 check (wait_no_show_min between 1 and 60),
  updated_at timestamptz not null default now(),
  check (max_radius_m >= first_radius_m)
);

-- Accounts ----------------------------------------------------------------------------------------------
create table mobility.accounts (
  id uuid primary key references auth.users (id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 120),
  email text,
  mobile text not null check (mobile ~ '^\+91[6-9][0-9]{9}$'),
  city_id smallint references mobility.cities (id),
  emergency_name text check (emergency_name is null or length(emergency_name) <= 120),
  emergency_phone text check (emergency_phone is null or emergency_phone ~ '^\+?[0-9]{10,13}$'),
  photo_path text,
  status mobility.account_status not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table mobility.account_roles (
  account_id uuid not null references mobility.accounts (id) on delete cascade,
  role mobility.mobility_role not null,
  status mobility.role_status not null,
  suspended_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (account_id, role)
);

create table mobility.saved_places (
  id bigint generated always as identity primary key,
  account_id uuid not null default auth.uid() references mobility.accounts (id) on delete cascade,
  label mobility.place_label not null default 'other',
  name text not null check (length(name) between 1 and 80),
  address text not null check (length(address) between 1 and 300),
  point extensions.geography(Point, 4326) not null,
  created_at timestamptz not null default now()
);
create index saved_places_account on mobility.saved_places (account_id);

-- Pilots ------------------------------------------------------------------------------------------------
create table mobility.pilot_vehicles (
  id bigint generated always as identity primary key,
  pilot_id uuid not null references mobility.accounts (id) on delete cascade,
  vehicle_type mobility.vehicle_type not null,
  make text not null check (length(make) between 1 and 60),
  model text not null check (length(model) between 1 and 60),
  colour text not null check (length(colour) between 1 and 30),
  registration text not null check (registration ~ '^[A-Z0-9]{6,12}$'),
  seats smallint not null check (seats between 1 and 8),
  parcel_capable boolean not null default true,
  status mobility.review_status not null default 'pending',
  created_at timestamptz not null default now(),
  unique (registration)
);
create index pilot_vehicles_pilot on mobility.pilot_vehicles (pilot_id);

create table mobility.pilot_profiles (
  account_id uuid primary key references mobility.accounts (id) on delete cascade,
  verification mobility.verification_status not null default 'draft',
  rejection_reason text,
  reviewed_by uuid,
  reviewed_at timestamptz,
  licence_number text check (licence_number is null or licence_number ~ '^[A-Z0-9-]{8,20}$'),
  licence_expiry date,
  quick_ride_enabled boolean not null default false,
  parcels_enabled boolean not null default false,
  active_vehicle_id bigint references mobility.pilot_vehicles (id) on delete set null,
  city_id smallint references mobility.cities (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table mobility.pilot_presence (
  account_id uuid primary key references mobility.pilot_profiles (account_id) on delete cascade,
  state mobility.presence_state not null default 'offline',
  point extensions.geography(Point, 4326),
  heading smallint check (heading between 0 and 359),
  speed_kmh numeric(5, 1) check (speed_kmh >= 0),
  accuracy_m numeric(7, 1) check (accuracy_m >= 0),
  updated_at timestamptz not null default now()
);
create index pilot_presence_online_point on mobility.pilot_presence using gist (point) where state = 'online';

create table mobility.pilot_documents (
  id bigint generated always as identity primary key,
  pilot_id uuid not null references mobility.accounts (id) on delete cascade,
  vehicle_id bigint references mobility.pilot_vehicles (id) on delete cascade,
  kind mobility.document_kind not null,
  storage_path text not null,
  expires_on date,
  status mobility.review_status not null default 'pending',
  review_note text,
  reviewed_by uuid,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  check ((kind in ('vehicle_rc', 'insurance')) = (vehicle_id is not null))
);
create index pilot_documents_pilot on mobility.pilot_documents (pilot_id);

-- Audit (insert-only, written by functions) -------------------------------------------------------------
create table mobility.audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor_id uuid,
  actor_kind mobility.actor_kind not null,
  action text not null,
  entity text not null,
  entity_id text,
  detail jsonb not null default '{}'
);
create index audit_log_entity on mobility.audit_log (entity, entity_id);

-- Helpers -----------------------------------------------------------------------------------------------
-- A platform admin who entered their second factor (aal2). The platform API uses the service role, so this
-- is a second line of defence for reads.
create function mobility.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select auth.jwt() ->> 'aal'), '') = 'aal2' and public.is_platform_admin();
$$;

-- The service role (portal server) or a platform admin.
create function mobility.is_trusted() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select auth.role()), '') = 'service_role' or mobility.is_admin();
$$;

create function mobility.has_role(p_role mobility.mobility_role) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from mobility.account_roles ar
    join mobility.accounts a on a.id = ar.account_id
    where ar.account_id = (select auth.uid()) and ar.role = p_role and ar.status = 'active' and a.status = 'active'
  );
$$;

create function mobility.audit(p_action text, p_entity text, p_entity_id text, p_detail jsonb default '{}')
returns void language sql security definer set search_path = '' as $$
  insert into mobility.audit_log (actor_id, actor_kind, action, entity, entity_id, detail)
  values (
    (select auth.uid()),
    case when (select auth.uid()) is null then 'system'::mobility.actor_kind
         when mobility.is_admin() then 'admin'::mobility.actor_kind
         else 'account'::mobility.actor_kind end,
    p_action, p_entity, p_entity_id, coalesce(p_detail, '{}')
  );
$$;

create function mobility.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

create trigger accounts_touch before update on mobility.accounts for each row execute function mobility.touch_updated_at();
create trigger account_roles_touch before update on mobility.account_roles for each row execute function mobility.touch_updated_at();
create trigger pilot_profiles_touch before update on mobility.pilot_profiles for each row execute function mobility.touch_updated_at();

-- Row level security ------------------------------------------------------------------------------------
alter table mobility.cities enable row level security;
alter table mobility.fare_rules enable row level security;
alter table mobility.dispatch_settings enable row level security;
alter table mobility.accounts enable row level security;
alter table mobility.account_roles enable row level security;
alter table mobility.saved_places enable row level security;
alter table mobility.pilot_vehicles enable row level security;
alter table mobility.pilot_profiles enable row level security;
alter table mobility.pilot_presence enable row level security;
alter table mobility.pilot_documents enable row level security;
alter table mobility.audit_log enable row level security;

grant select on mobility.cities, mobility.fare_rules, mobility.dispatch_settings, mobility.accounts,
  mobility.account_roles, mobility.saved_places, mobility.pilot_vehicles, mobility.pilot_profiles,
  mobility.pilot_presence, mobility.pilot_documents, mobility.audit_log to authenticated;
grant insert, update, delete on mobility.saved_places to authenticated;

create policy cities_read on mobility.cities for select to authenticated using (active or mobility.is_admin());
create policy fare_rules_read on mobility.fare_rules for select to authenticated using (active or mobility.is_admin());
create policy dispatch_settings_read on mobility.dispatch_settings for select to authenticated using (true);

create policy accounts_own on mobility.accounts for select to authenticated
  using (id = (select auth.uid()) or mobility.is_admin());
create policy account_roles_own on mobility.account_roles for select to authenticated
  using (account_id = (select auth.uid()) or mobility.is_admin());

create policy saved_places_read on mobility.saved_places for select to authenticated
  using (account_id = (select auth.uid()) or mobility.is_admin());
create policy saved_places_insert on mobility.saved_places for insert to authenticated
  with check (
    account_id = (select auth.uid())
    and exists (select 1 from mobility.accounts a where a.id = (select auth.uid()) and a.status = 'active')
    and (select count(*) from mobility.saved_places p where p.account_id = (select auth.uid())) < 10
  );
create policy saved_places_update on mobility.saved_places for update to authenticated
  using (account_id = (select auth.uid())) with check (account_id = (select auth.uid()));
create policy saved_places_delete on mobility.saved_places for delete to authenticated
  using (account_id = (select auth.uid()));

create policy pilot_profiles_own on mobility.pilot_profiles for select to authenticated
  using (account_id = (select auth.uid()) or mobility.is_admin());
create policy pilot_documents_own on mobility.pilot_documents for select to authenticated
  using (pilot_id = (select auth.uid()) or mobility.is_admin());
create policy audit_log_admin on mobility.audit_log for select to authenticated using (mobility.is_admin());
-- pilot_vehicles and pilot_presence get their party rules in part 2, once trips exist.
create policy pilot_vehicles_own on mobility.pilot_vehicles for select to authenticated
  using (pilot_id = (select auth.uid()) or mobility.is_admin());
create policy pilot_presence_own on mobility.pilot_presence for select to authenticated
  using (account_id = (select auth.uid()) or mobility.is_admin());

-- Postgres grants EXECUTE on new functions to PUBLIC by default, and that can't be revoked per schema, so every
-- mobility migration ends by revoking everything and granting back only what is meant to be callable.
revoke all on all functions in schema mobility from public, anon, authenticated;
revoke all on all tables in schema mobility from public, anon;
revoke all on all sequences in schema mobility from public, anon, authenticated;
grant all on all tables in schema mobility to service_role;
grant all on all sequences in schema mobility to service_role;
grant execute on all functions in schema mobility to service_role;
grant execute on function mobility.is_admin(), mobility.is_trusted(), mobility.has_role(mobility.mobility_role)
  to authenticated;
