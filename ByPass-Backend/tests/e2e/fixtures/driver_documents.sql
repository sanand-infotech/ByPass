-- Live in production (applied by the portal team from the portal repo scripts/database_migration_driver_documents.sql)
-- Kept in sync with production (2026-12-11): review_status also allows 'rejected'.
-- but missing from database/remote/base-public-schema.sql (captured 2026-12-10). Copied verbatim for the e2e stack.
-- Migration: driver_documents and driver_vehicle_details
-- Run this against your Supabase project (SQL Editor or supabase db push).
-- Creates the two tables needed by the /api/v1/drivers/documents and
-- /api/v1/drivers/vehicle-details REST endpoints.

-- -------------------------------------------------------------------------
-- driver_documents
-- -------------------------------------------------------------------------
-- One row per document kind per driver (upserted via org_id,driver_id,kind).
-- Storage images live in the `driver-documents` Supabase Storage bucket.

create table if not exists driver_documents (
  id               bigserial primary key,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  org_id           bigint      not null references org(id)     on delete cascade,
  driver_id        bigint      not null references drivers(id) on delete cascade,
  kind             text        not null
                     check (kind in ('profile_photo','driving_licence','national_id','vehicle_registration')),
  storage_path     text        not null,
  review_status    text        not null default 'submitted'
                     check (review_status in ('submitted','verified','rejected','change_requested','change_approved')),
  reviewed_at      timestamptz,
  reviewed_by      bigint references users(id) on delete set null,
  review_note      text,

  constraint driver_documents_org_driver_kind_key unique (org_id, driver_id, kind)
);

-- Index for the GET query (fetch all docs for a driver).
create index if not exists driver_documents_driver_idx on driver_documents (org_id, driver_id);

-- RLS: drivers see/insert only their own rows; org managers (desktop) see all in their org.
alter table driver_documents enable row level security;

create policy "Driver: own documents" on driver_documents
  for all
  using (
    driver_id = (
      select id from drivers where uuid = auth.uid() and org_id = driver_documents.org_id
      limit 1
    )
  );

create policy "Org manager: all documents" on driver_documents
  for all
  using (
    org_id = (select org_id from users where uuid = auth.uid() limit 1)
    and exists (
      select 1 from desktop where uuid = auth.uid()
    )
  );

-- -------------------------------------------------------------------------
-- driver_vehicle_details
-- -------------------------------------------------------------------------
-- One row per driver (upserted via org_id,driver_id).

create table if not exists driver_vehicle_details (
  id                      bigserial primary key,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  org_id                  bigint      not null references org(id)     on delete cascade,
  driver_id               bigint      not null references drivers(id) on delete cascade,
  registration_number     text,
  engine_number           text,
  model                   text,
  insurance_policy_number text,
  insurer                 text,
  insurance_expiry        date,
  review_status           text        not null default 'submitted'
                            check (review_status in ('submitted','verified','rejected','change_requested','change_approved')),
  reviewed_at             timestamptz,
  reviewed_by             bigint references users(id) on delete set null,
  review_note             text,

  constraint driver_vehicle_details_org_driver_key unique (org_id, driver_id)
);

create index if not exists driver_vehicle_details_driver_idx on driver_vehicle_details (org_id, driver_id);

alter table driver_vehicle_details enable row level security;

create policy "Driver: own vehicle details" on driver_vehicle_details
  for all
  using (
    driver_id = (
      select id from drivers where uuid = auth.uid() and org_id = driver_vehicle_details.org_id
      limit 1
    )
  );

create policy "Org manager: all vehicle details" on driver_vehicle_details
  for all
  using (
    org_id = (select org_id from users where uuid = auth.uid() limit 1)
    and exists (
      select 1 from desktop where uuid = auth.uid()
    )
  );

-- -------------------------------------------------------------------------
-- Supabase Storage bucket
-- -------------------------------------------------------------------------
-- Create via Dashboard > Storage > New bucket, or run once via the
-- Supabase Management API. Set it to private (not public).
--
-- insert into storage.buckets (id, name, public)
-- values ('driver-documents', 'driver-documents', false)
-- on conflict do nothing;

-- Private bucket the portal uploads driver documents to (commented out in the portal script).
insert into storage.buckets (id, name, public)
values ('driver-documents', 'driver-documents', false)
on conflict (id) do nothing;

-- Public bucket that exists in production (recorded in discovery/ by scripts/pull-remote.sh).
insert into storage.buckets (id, name, public)
values ('signatures', 'signatures', true)
on conflict (id) do nothing;
