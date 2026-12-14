-- ByPass root console: Sanand's platform administrators and the organisation service model.
--
-- 1. platform_admins: auth users who run the ByPass root console. They can create organisations
--    and see or book trips in every organisation. The console's APIs (portal /api/v1/platform/*)
--    check this table, then use the service role on the server; no RLS policy grants cross-org
--    access to ordinary sessions.
-- 2. org.service_model: 'managed' (Sanand runs the transport for the organisation) or
--    'portal_only' (the organisation uses the ByPass portal itself).
-- 3. trip_events.source gains 'platform' for changes made from the root console.

begin;

create table if not exists public.platform_admins (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  note       text null
);

comment on table public.platform_admins is
  'Sanand staff who use the ByPass root console (cross-organisation access through the portal API).';

alter table public.platform_admins enable row level security;

-- A signed-in user may only see whether they themselves are a platform admin.
drop policy if exists platform_admins_self_select on public.platform_admins;
create policy platform_admins_self_select on public.platform_admins for select to authenticated
  using (user_id = auth.uid());

revoke all on public.platform_admins from anon;
revoke insert, update, delete on public.platform_admins from authenticated;
grant select on public.platform_admins to authenticated;

create or replace function public.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.platform_admins where user_id = auth.uid());
$$;

revoke all on function public.is_platform_admin() from public, anon;
grant execute on function public.is_platform_admin() to authenticated;

alter table public.org add column if not exists service_model text not null default 'portal_only';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'org_service_model_check') then
    alter table public.org add constraint org_service_model_check
      check (service_model in ('managed', 'portal_only'));
  end if;
end $$;

comment on column public.org.service_model is
  'managed: transport run by Sanand for the organisation; portal_only: the organisation runs it in the portal.';

alter table public.trip_events drop constraint if exists trip_events_source_check;
alter table public.trip_events add constraint trip_events_source_check
  check (source in ('portal', 'api', 'import', 'platform'));

commit;
