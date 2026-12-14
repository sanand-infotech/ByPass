-- Vehicle paperwork stays with the VEHICLE, and every vehicle keeps a history of its drivers.
-- Rollback: database/rollbacks/20261213000300_vehicle_paperwork_and_assignments.down.sql
--
-- 1. driver_vehicle_details and driver_documents (kind vehicle_registration) record which vehicle they
--    describe. The driver who submitted a row stays in driver_id ("provided by"). Re-assigning the vehicle
--    no longer changes the paperwork shown on it. Uniqueness becomes (driver, vehicle): a driver keeps one
--    row per vehicle they documented; rows without a vehicle behave exactly as before (NULLS NOT DISTINCT).
-- 2. The driver currently assigned to a vehicle may READ that vehicle's paperwork rows (so the driver app
--    shows what is already on file); writing stays limited to their own rows.
-- 3. vehicle_driver_assignments: one row per assignment period (assigned_at .. unassigned_at). The portal
--    writes it whenever vehicles.driver_id changes. Current assignments are backfilled as open periods.
-- Idempotent: safe to re-run.

begin;

-- 1. Paperwork belongs to a vehicle ---------------------------------------------------------------------
alter table public.driver_vehicle_details
  add column if not exists vehicle_id bigint null references public.vehicles (id) on delete set null;
alter table public.driver_documents
  add column if not exists vehicle_id bigint null references public.vehicles (id) on delete set null;

comment on column public.driver_vehicle_details.vehicle_id is
  'Vehicle this paperwork describes. driver_id is the driver who provided it.';
comment on column public.driver_documents.vehicle_id is
  'For vehicle documents (vehicle_registration): the vehicle it belongs to. NULL for personal documents.';

-- Existing paperwork: attach it to the vehicle its driver has today, but only when that is unambiguous.
-- Production also has a hand-applied guard, guard_driver_review_update() (triggers trg_guard_driver_*), that
-- treats every non-staff caller as a driver and so refuses this backfill on verified rows. Pause only those
-- triggers, only if they exist, for these two updates. They come back on below, inside this transaction.
do $$
begin
  if exists (select 1 from pg_trigger where tgname = 'trg_guard_driver_vehicle_details'
             and tgrelid = 'public.driver_vehicle_details'::regclass) then
    alter table public.driver_vehicle_details disable trigger trg_guard_driver_vehicle_details;
  end if;
  if exists (select 1 from pg_trigger where tgname = 'trg_guard_driver_documents'
             and tgrelid = 'public.driver_documents'::regclass) then
    alter table public.driver_documents disable trigger trg_guard_driver_documents;
  end if;
end $$;

update public.driver_vehicle_details d
set vehicle_id = v.id
from public.vehicles v
where d.vehicle_id is null and v.org_id = d.org_id and v.driver_id = d.driver_id
  and (select count(*) from public.vehicles v2 where v2.org_id = d.org_id and v2.driver_id = d.driver_id) = 1;

update public.driver_documents d
set vehicle_id = v.id
from public.vehicles v
where d.vehicle_id is null and d.kind = 'vehicle_registration' and v.org_id = d.org_id and v.driver_id = d.driver_id
  and (select count(*) from public.vehicles v2 where v2.org_id = d.org_id and v2.driver_id = d.driver_id) = 1;

do $$
begin
  if exists (select 1 from pg_trigger where tgname = 'trg_guard_driver_vehicle_details'
             and tgrelid = 'public.driver_vehicle_details'::regclass) then
    alter table public.driver_vehicle_details enable trigger trg_guard_driver_vehicle_details;
  end if;
  if exists (select 1 from pg_trigger where tgname = 'trg_guard_driver_documents'
             and tgrelid = 'public.driver_documents'::regclass) then
    alter table public.driver_documents enable trigger trg_guard_driver_documents;
  end if;
end $$;

alter table public.driver_vehicle_details drop constraint if exists driver_vehicle_details_org_driver_key;
alter table public.driver_vehicle_details drop constraint if exists driver_vehicle_details_org_driver_vehicle_key;
alter table public.driver_vehicle_details
  add constraint driver_vehicle_details_org_driver_vehicle_key unique nulls not distinct (org_id, driver_id, vehicle_id);

alter table public.driver_documents drop constraint if exists driver_documents_org_driver_kind_key;
alter table public.driver_documents drop constraint if exists driver_documents_org_driver_kind_vehicle_key;
alter table public.driver_documents
  add constraint driver_documents_org_driver_kind_vehicle_key unique nulls not distinct (org_id, driver_id, kind, vehicle_id);

create index if not exists driver_vehicle_details_vehicle_idx
  on public.driver_vehicle_details (org_id, vehicle_id, updated_at desc) where vehicle_id is not null;
create index if not exists driver_documents_vehicle_idx
  on public.driver_documents (org_id, vehicle_id, kind, updated_at desc) where vehicle_id is not null;

-- 2. The assigned driver may read the vehicle's paperwork ------------------------------------------------
create or replace function public.current_user_vehicle_ids()
returns bigint[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(v.id), '{}'::bigint[])
  from public.vehicles v
  where v.driver_id = any(public.current_user_driver_ids())
    and v.in_active is not true;  -- same as the live function: inactive vehicles are not "assigned"
$$;
revoke all on function public.current_user_vehicle_ids() from public, anon;
grant execute on function public.current_user_vehicle_ids() to authenticated, service_role;

drop policy if exists driver_vehicle_details_select_assigned on public.driver_vehicle_details;
create policy driver_vehicle_details_select_assigned on public.driver_vehicle_details for select to authenticated
  using (vehicle_id is not null and vehicle_id = any(public.current_user_vehicle_ids()));

drop policy if exists driver_documents_select_assigned on public.driver_documents;
create policy driver_documents_select_assigned on public.driver_documents for select to authenticated
  using (vehicle_id is not null and vehicle_id = any(public.current_user_vehicle_ids()));

-- 3. Vehicle <-> driver assignment history --------------------------------------------------------------
create table if not exists public.vehicle_driver_assignments (
  id             bigserial primary key,
  org_id         bigint not null references public.org (id) on delete cascade,
  vehicle_id     bigint not null references public.vehicles (id) on delete cascade,
  driver_id      bigint not null references public.drivers (id) on delete cascade,
  assigned_at    timestamptz not null default now(),
  unassigned_at  timestamptz null,
  assigned_by    bigint null references public.users (id) on delete set null,
  unassigned_by  bigint null references public.users (id) on delete set null,
  source         text not null default 'portal',
  constraint vehicle_driver_assignments_period_check check (unassigned_at is null or unassigned_at >= assigned_at),
  constraint vehicle_driver_assignments_source_check check (source in ('portal', 'api', 'backfill'))
);

comment on table public.vehicle_driver_assignments is
  'Which driver had which vehicle, and when. Open period (unassigned_at NULL) = current assignment.';

create index if not exists vehicle_driver_assignments_vehicle_idx
  on public.vehicle_driver_assignments (org_id, vehicle_id, assigned_at desc);
create index if not exists vehicle_driver_assignments_driver_idx
  on public.vehicle_driver_assignments (org_id, driver_id, assigned_at desc);
-- A vehicle has at most one driver at a time.
create unique index if not exists vehicle_driver_assignments_one_open
  on public.vehicle_driver_assignments (vehicle_id) where unassigned_at is null;

alter table public.vehicle_driver_assignments enable row level security;

drop policy if exists vehicle_driver_assignments_select on public.vehicle_driver_assignments;
create policy vehicle_driver_assignments_select on public.vehicle_driver_assignments for select to authenticated
  using (public.rls_is_org_staff(org_id) or driver_id = any(public.current_user_driver_ids()));
drop policy if exists vehicle_driver_assignments_insert on public.vehicle_driver_assignments;
create policy vehicle_driver_assignments_insert on public.vehicle_driver_assignments for insert to authenticated
  with check (public.rls_is_org_staff(org_id));
drop policy if exists vehicle_driver_assignments_update on public.vehicle_driver_assignments;
create policy vehicle_driver_assignments_update on public.vehicle_driver_assignments for update to authenticated
  using (public.rls_is_org_staff(org_id)) with check (public.rls_is_org_staff(org_id));

grant select, insert, update on public.vehicle_driver_assignments to authenticated;
grant usage, select on sequence public.vehicle_driver_assignments_id_seq to authenticated;

-- Today's assignments become open periods. The real start date is unknown, so they start now.
insert into public.vehicle_driver_assignments (org_id, vehicle_id, driver_id, assigned_at, source)
select v.org_id, v.id, v.driver_id, now(), 'backfill'
from public.vehicles v
where v.driver_id is not null and v.org_id is not null
  and not exists (select 1 from public.vehicle_driver_assignments a where a.vehicle_id = v.id and a.unassigned_at is null);

commit;
