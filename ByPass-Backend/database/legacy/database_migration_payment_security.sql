-- =====================================================================
-- RouteMe - Payment Module: write-path authorisation
-- =====================================================================
-- Closes the gap where the org-admin-only rules were enforced purely in the
-- desktop UI. With no RLS anywhere in this database, any authenticated
-- client could previously have called PostgREST directly and, for example,
-- marked a driver's payment settled:
--
--   .from('payment_run_items').update({'is_paid': true, 'paid_by': <self>})
--
-- Rules enforced here, matching the product decision:
--   * payment formulas (profiles, settings, adjustments) -> ORG ADMIN ONLY
--   * generating and viewing payment reports           -> any desktop user
--   * marking a payment settled (settling)             -> ORG ADMIN ONLY
--   * approving / closing a period                     -> ORG ADMIN ONLY
--   * audit log                                        -> append-only
--
-- RLS handles row scoping (which org's rows you can see). It cannot restrict
-- columns, so column-level protection on the settlement fields is done with
-- BEFORE UPDATE triggers.
--
-- SCOPE: enables RLS on the six payment_* tables ONLY. The twelve pre-existing
-- tables are deliberately left alone so the driver and rider apps are
-- unaffected. Their lack of RLS is a separate, larger project.
--
-- Idempotent: safe to re-run.
-- =====================================================================


-- ---------------------------------------------------------------------
-- Helper functions
-- ---------------------------------------------------------------------
-- SECURITY DEFINER so the policies can read public.users / public.org without
-- recursing through those tables' own (absent) policies, and so the lookup is
-- not subject to the caller's row visibility.
--
-- Returns NULL for anyone who is not a desktop console user, which makes every
-- policy below deny by default for drivers and passengers.

create or replace function public.current_desktop_org_id()
returns bigint
language sql
stable
security definer
set search_path = public
as $$
  select u.org_id
  from public.users u
  where u.uuid = auth.uid()
    and u.user_type = 'desktop'
    and u.is_active is not false
  limit 1;
$$;

create or replace function public.is_payment_org_admin(p_org_id bigint)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.users u
    join public.org o on o.id = u.org_id
    where u.uuid = auth.uid()
      and u.user_type = 'desktop'
      and u.is_active is not false
      and u.org_id = p_org_id
      and o.admin = u.uuid
  );
$$;

revoke all on function public.current_desktop_org_id() from public;
revoke all on function public.is_payment_org_admin(bigint) from public;
grant execute on function public.current_desktop_org_id() to authenticated;
grant execute on function public.is_payment_org_admin(bigint) to authenticated;


-- ---------------------------------------------------------------------
-- Reusable policy helpers
-- ---------------------------------------------------------------------
drop policy if exists payment_select_own_org on public.payment_settings;
drop policy if exists payment_select_own_org on public.payment_profiles;
drop policy if exists payment_select_own_org on public.payment_periods;
drop policy if exists payment_select_own_org on public.payment_run_items;
drop policy if exists payment_select_own_org on public.payment_adjustments;
drop policy if exists payment_select_own_org on public.payment_audit_log;

-- Reading reports is open to every desktop user in the org.
create policy payment_select_own_org on public.payment_settings
  for select to authenticated
  using (org_id = public.current_desktop_org_id());

create policy payment_select_own_org on public.payment_profiles
  for select to authenticated
  using (org_id = public.current_desktop_org_id());

create policy payment_select_own_org on public.payment_periods
  for select to authenticated
  using (org_id = public.current_desktop_org_id());

create policy payment_select_own_org on public.payment_run_items
  for select to authenticated
  using (org_id = public.current_desktop_org_id());

create policy payment_select_own_org on public.payment_adjustments
  for select to authenticated
  using (org_id = public.current_desktop_org_id());

create policy payment_select_own_org on public.payment_audit_log
  for select to authenticated
  using (org_id = public.current_desktop_org_id());


-- ---------------------------------------------------------------------
-- payment_settings + payment_profiles: ORG ADMIN ONLY writes
-- ---------------------------------------------------------------------
drop policy if exists payment_admin_write_settings on public.payment_settings;
create policy payment_admin_write_settings on public.payment_settings
  for all to authenticated
  using (org_id = public.current_desktop_org_id()
         and public.is_payment_org_admin(org_id))
  with check (org_id = public.current_desktop_org_id()
              and public.is_payment_org_admin(org_id));

drop policy if exists payment_admin_write_profiles on public.payment_profiles;
create policy payment_admin_write_profiles on public.payment_profiles
  for all to authenticated
  using (org_id = public.current_desktop_org_id()
         and public.is_payment_org_admin(org_id))
  with check (org_id = public.current_desktop_org_id()
              and public.is_payment_org_admin(org_id));


-- ---------------------------------------------------------------------
-- payment_adjustments: ORG ADMIN ONLY (they move money)
-- ---------------------------------------------------------------------
drop policy if exists payment_admin_write_adjustments on public.payment_adjustments;
create policy payment_admin_write_adjustments on public.payment_adjustments
  for all to authenticated
  using (org_id = public.current_desktop_org_id()
         and public.is_payment_org_admin(org_id))
  with check (org_id = public.current_desktop_org_id()
              and public.is_payment_org_admin(org_id));


-- ---------------------------------------------------------------------
-- payment_periods + payment_run_items: any desktop user may GENERATE,
-- but only the org admin may APPROVE / CLOSE / SETTLE.
--
-- Row scoping allows any desktop user in the org to insert and update, which is
-- what report generation needs. The status and settlement columns are then
-- protected by the triggers below.
-- ---------------------------------------------------------------------
drop policy if exists payment_desktop_write_periods on public.payment_periods;
create policy payment_desktop_write_periods on public.payment_periods
  for all to authenticated
  using (org_id = public.current_desktop_org_id())
  with check (org_id = public.current_desktop_org_id());

drop policy if exists payment_desktop_write_items on public.payment_run_items;
create policy payment_desktop_write_items on public.payment_run_items
  for all to authenticated
  using (org_id = public.current_desktop_org_id())
  with check (org_id = public.current_desktop_org_id());


-- ---------------------------------------------------------------------
-- payment_audit_log: append-only for desktop users, never editable
-- ---------------------------------------------------------------------
drop policy if exists payment_insert_audit on public.payment_audit_log;
create policy payment_insert_audit on public.payment_audit_log
  for insert to authenticated
  with check (org_id = public.current_desktop_org_id());

-- Deliberately no UPDATE or DELETE policy: the audit trail is immutable.


-- ---------------------------------------------------------------------
-- Trigger: only the org admin may change settlement columns
-- ---------------------------------------------------------------------
-- RLS cannot restrict columns, so without this any desktop user could settle a
-- payment by writing is_paid / paid_by directly. The recomputed money columns
-- stay writable by everyone, because regenerating a report is a normal desktop
-- action and must never clear the settlement record.
create or replace function public.guard_payment_settlement_columns()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    -- A brand new line must not arrive pre-settled.
    if new.is_paid or new.paid_at is not null or new.paid_by is not null
       or new.paid_amount <> 0 then
      if not public.is_payment_org_admin(new.org_id) then
        raise exception 'Only the organisation admin may create a settled payment line'
          using errcode = '42501';
      end if;
    end if;
    return new;
  end if;

  if new.is_paid is distinct from old.is_paid
     or new.paid_at is distinct from old.paid_at
     or new.paid_by is distinct from old.paid_by
     or new.paid_amount is distinct from old.paid_amount
     or new.payment_reference is distinct from old.payment_reference then
    if not public.is_payment_org_admin(new.org_id) then
      raise exception 'Only the organisation admin may mark a payment as paid'
        using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_guard_payment_settlement on public.payment_run_items;
create trigger trg_guard_payment_settlement
  before insert or update on public.payment_run_items
  for each row execute function public.guard_payment_settlement_columns();


-- ---------------------------------------------------------------------
-- Trigger: only the org admin may approve, close, or mark a period paid
-- ---------------------------------------------------------------------
create or replace function public.guard_payment_period_status()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- draft/generated/approved are reachable during normal report work.
  -- paid/closed mean the money has been signed off.
  if new.status in ('paid', 'closed') then
    if tg_op = 'INSERT' then
      if not public.is_payment_org_admin(new.org_id) then
        raise exception 'Only the organisation admin may create a % payment period', new.status
          using errcode = '42501';
      end if;
    elsif new.status is distinct from old.status then
      if not public.is_payment_org_admin(new.org_id) then
        raise exception 'Only the organisation admin may move a payment period to %', new.status
          using errcode = '42501';
      end if;
    end if;
  end if;

  if new.approved_by is distinct from old.approved_by
     or new.closed_by is distinct from old.closed_by
     or new.approved_at is distinct from old.approved_at
     or new.closed_at is distinct from old.closed_at then
    if not public.is_payment_org_admin(new.org_id) then
      raise exception 'Only the organisation admin may approve or close a payment period'
        using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_guard_payment_period_status on public.payment_periods;
create trigger trg_guard_payment_period_status
  before insert or update on public.payment_periods
  for each row execute function public.guard_payment_period_status();


-- ---------------------------------------------------------------------
-- Enable RLS
-- ---------------------------------------------------------------------
-- Done last so the policies above already exist when the tables start
-- enforcing. With RLS on and no matching policy, access is denied.
--
-- CAVEAT: a table OWNER bypasses RLS unless FORCE ROW LEVEL SECURITY is also
-- set. Supabase clients connect as anon/authenticated so these policies do
-- apply to them, and service_role (used by the edge functions) bypasses RLS by
-- design. FORCE is deliberately not enabled here: it would also block the
-- migration and any legitimate owner-level maintenance. Add
--   alter table ... force row level security;
-- if you need owner access locked down too.
alter table public.payment_settings   enable row level security;
alter table public.payment_profiles   enable row level security;
alter table public.payment_periods    enable row level security;
alter table public.payment_run_items  enable row level security;
alter table public.payment_adjustments enable row level security;
alter table public.payment_audit_log  enable row level security;


-- ---------------------------------------------------------------------
-- Sanity checks (read-only; run after applying)
-- ---------------------------------------------------------------------
-- Expect six rows, allrowsecurity = true.
--   select relname, relrowsecurity from pg_class
--   where relname like 'payment_%' and relkind = 'r' order by relname;
--
-- Expect ten policies across the six tables.
--   select tablename, policyname, cmd from pg_policies
--   where tablename like 'payment_%' order by tablename, policyname;
--
-- Verify a non-admin cannot settle, while an admin still can. Run as the
-- anon/authenticated role with a driver's or a desktop user's JWT:
--   update public.payment_run_items
--      set is_paid = true, paid_by = <users.id>, paid_at = now()
--    where id = <any line>;
--   -- expect: ERROR 42501 Only the organisation admin may mark a payment as paid
