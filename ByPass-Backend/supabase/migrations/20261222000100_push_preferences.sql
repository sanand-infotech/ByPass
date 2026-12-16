-- Push notification controls.
--
--   org_push_settings: per organization, which push categories are sent at all (disabled_categories) and which
--     ones users may not mute (locked_categories). No row means everything is sent and only trip assignments
--     are locked (the portal applies that default).
--   user_push_preferences: per user, the categories they muted in the app. A muted notification is still saved
--     in their in-app inbox (public.notifications); only the phone push is skipped.
--
-- Category keys are defined in the portal (src/lib/notifications/push-categories.ts); unknown keys are ignored.
-- Only the portal reads and writes these tables, with the service role after its own permission checks, so
-- signed-in users get no direct access.
--
-- Idempotent. Deletes nothing. Rollback: database/rollbacks/20261222000100_push_preferences.down.sql
begin;

create table if not exists public.org_push_settings (
  org_id              bigint not null,
  disabled_categories text[] not null default '{}',
  locked_categories   text[] not null default '{trip_assigned}',
  updated_at          timestamp with time zone not null default now(),
  updated_by          bigint null,
  constraint org_push_settings_pkey primary key (org_id),
  constraint org_push_settings_org_fkey foreign key (org_id) references public.org (id) on delete cascade,
  constraint org_push_settings_user_fkey foreign key (updated_by) references public.users (id) on delete set null,
  constraint org_push_settings_size_check check (
    cardinality(disabled_categories) <= 50 and cardinality(locked_categories) <= 50
  )
);

create table if not exists public.user_push_preferences (
  user_id          bigint not null,
  org_id           bigint not null,
  muted_categories text[] not null default '{}',
  updated_at       timestamp with time zone not null default now(),
  constraint user_push_preferences_pkey primary key (user_id),
  constraint user_push_preferences_user_fkey foreign key (user_id) references public.users (id) on delete cascade,
  constraint user_push_preferences_org_fkey foreign key (org_id) references public.org (id) on delete cascade,
  constraint user_push_preferences_size_check check (cardinality(muted_categories) <= 50)
);

create index if not exists idx_user_push_preferences_org on public.user_push_preferences (org_id);

alter table public.org_push_settings enable row level security;
alter table public.user_push_preferences enable row level security;

-- Supabase grants new tables to anon/authenticated by default; take that back. No policies: service role only.
revoke all on public.org_push_settings from anon, authenticated;
revoke all on public.user_push_preferences from anon, authenticated;
grant all on public.org_push_settings to service_role;
grant all on public.user_push_preferences to service_role;

commit;
