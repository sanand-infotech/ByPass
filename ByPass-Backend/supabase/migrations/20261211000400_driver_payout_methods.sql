-- Driver payout methods (bank account / Zelle / PayPal / Venmo / Cash App / other).
--
-- Matches the iOS PaymentInformationView model (type, masked detail, default flag; fetch / save / set default /
-- remove) so Android, iOS and the portal share one source of truth.
--
-- Sensitive data:
--   * account_number and routing_number are NOT readable by the API roles (column privileges). Apps and the
--     portal read `masked_detail` (generated in the database). Payment admins of the driver's org read full
--     details only through public.payout_method_full_details(id).
--   * Rows are never deleted by API roles; "remove" sets archived_at so payment history stays auditable.
-- Access (RLS): the driver manages their own methods; office staff of the org can read and manage them.
--
-- Rollback: database/rollbacks/20261211000400_driver_payout_methods.down.sql

begin;

create table if not exists public.driver_payout_methods (
  id              uuid        primary key default gen_random_uuid(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  org_id          bigint      not null references public.org (id) on delete cascade,
  driver_id       bigint      not null references public.drivers (id) on delete cascade,
  method_type     text        not null
                    check (method_type in ('bank_account', 'zelle', 'paypal', 'venmo', 'cash_app', 'other')),
  account_holder  text        null check (account_holder is null or char_length(btrim(account_holder)) between 2 and 120),
  routing_number  text        null check (routing_number is null or routing_number ~ '^\d{9}$'),
  account_number  text        null check (account_number is null or account_number ~ '^\d{4,17}$'),
  account_type    text        null check (account_type is null or account_type in ('checking', 'savings')),
  payment_handle  text        null check (payment_handle is null or char_length(btrim(payment_handle)) between 2 and 120),
  is_default      boolean     not null default false,
  archived_at     timestamptz null,
  created_by      uuid        null default auth.uid(),
  masked_detail   text        generated always as (
                    case when method_type = 'bank_account'
                         then coalesce(initcap(account_type), 'Account') || ' •••• ' || right(account_number, 4)
                         else payment_handle end
                  ) stored,
  constraint driver_payout_methods_bank_fields check (
    method_type <> 'bank_account'
    or (account_holder is not null and routing_number is not null and account_number is not null
        and account_type is not null and payment_handle is null)
  ),
  constraint driver_payout_methods_handle_fields check (
    method_type = 'bank_account'
    or (payment_handle is not null and routing_number is null and account_number is null)
  ),
  constraint driver_payout_methods_archived_not_default check (archived_at is null or not is_default)
);

create index if not exists idx_driver_payout_methods_driver
  on public.driver_payout_methods (driver_id) where archived_at is null;
create unique index if not exists uq_driver_payout_methods_one_default
  on public.driver_payout_methods (driver_id) where is_default and archived_at is null;

-- ABA routing number checksum (3·d1 + 7·d2 + 1·d3 + … ≡ 0 mod 10).
create or replace function public.payout_routing_number_valid(p text)
returns boolean language sql immutable as $$
  select p ~ '^\d{9}$' and (
      3 * (substr(p,1,1)::int + substr(p,4,1)::int + substr(p,7,1)::int)
    + 7 * (substr(p,2,1)::int + substr(p,5,1)::int + substr(p,8,1)::int)
    + 1 * (substr(p,3,1)::int + substr(p,6,1)::int + substr(p,9,1)::int)
  ) % 10 = 0;
$$;

-- Validation and ownership rules that RLS cannot express.
create or replace function public.guard_driver_payout_method()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_staff boolean := public.rls_is_trusted_caller() or public.rls_is_org_staff(coalesce(old.org_id, new.org_id));
begin
  if new.method_type = 'bank_account' and not public.payout_routing_number_valid(new.routing_number) then
    raise exception 'Routing number is not valid' using errcode = '22023';
  end if;
  new.account_holder := nullif(btrim(new.account_holder), '');
  new.payment_handle := nullif(btrim(new.payment_handle), '');
  -- The driver must belong to the row's org.
  if not exists (select 1 from public.drivers d where d.id = new.driver_id and d.org_id = new.org_id) then
    raise exception 'Driver does not belong to this organisation' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' then
    if new.org_id is distinct from old.org_id or new.driver_id is distinct from old.driver_id
       or new.created_by is distinct from old.created_by or new.created_at is distinct from old.created_at then
      raise exception 'These fields cannot change' using errcode = '42501';
    end if;
    if old.archived_at is not null and not v_staff then
      raise exception 'This payout method was removed' using errcode = '42501';
    end if;
    -- Payout details are replaced by adding a new method, never edited in place (keeps an audit trail).
    if (new.method_type, new.account_holder, new.routing_number, new.account_number, new.account_type, new.payment_handle)
       is distinct from (old.method_type, old.account_holder, old.routing_number, old.account_number, old.account_type, old.payment_handle) then
      raise exception 'Add a new payout method instead of editing this one' using errcode = '42501';
    end if;
  end if;
  if tg_op = 'INSERT' and not v_staff then
    new.created_by := auth.uid();
  end if;
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists guard_driver_payout_method on public.driver_payout_methods;
create trigger guard_driver_payout_method before insert or update on public.driver_payout_methods
  for each row execute function public.guard_driver_payout_method();

-- RLS ---------------------------------------------------------------------------------------------------------
alter table public.driver_payout_methods enable row level security;

drop policy if exists payout_methods_select on public.driver_payout_methods;
create policy payout_methods_select on public.driver_payout_methods for select to authenticated
  using (public.rls_is_org_staff(org_id)
         or (driver_id = any(public.current_user_driver_ids()) and org_id = public.current_user_org_id()));

drop policy if exists payout_methods_insert on public.driver_payout_methods;
create policy payout_methods_insert on public.driver_payout_methods for insert to authenticated
  with check (public.rls_is_org_staff(org_id)
              or (driver_id = any(public.current_user_driver_ids()) and org_id = public.current_user_org_id()));

drop policy if exists payout_methods_update on public.driver_payout_methods;
create policy payout_methods_update on public.driver_payout_methods for update to authenticated
  using (public.rls_is_org_staff(org_id)
         or (driver_id = any(public.current_user_driver_ids()) and org_id = public.current_user_org_id()))
  with check (public.rls_is_org_staff(org_id)
              or (driver_id = any(public.current_user_driver_ids()) and org_id = public.current_user_org_id()));
-- No DELETE policy: removal is archived_at.

-- Column privileges: full account and routing numbers are write-only for API roles. --------------------------
revoke all on public.driver_payout_methods from anon, authenticated;
grant select (id, created_at, updated_at, org_id, driver_id, method_type, account_holder, account_type,
              payment_handle, is_default, archived_at, created_by, masked_detail)
  on public.driver_payout_methods to authenticated;
grant insert (org_id, driver_id, method_type, account_holder, routing_number, account_number, account_type,
              payment_handle, is_default)
  on public.driver_payout_methods to authenticated;
grant update (is_default, archived_at) on public.driver_payout_methods to authenticated;

-- Make one method the default (and only one). -----------------------------------------------------------------
create or replace function public.set_default_payout_method(p_id uuid)
returns void language plpgsql security invoker set search_path = public as $$
declare v_driver bigint;
begin
  select driver_id into v_driver from public.driver_payout_methods where id = p_id and archived_at is null;
  if v_driver is null then
    raise exception 'Payout method not found' using errcode = 'P0002';
  end if;
  update public.driver_payout_methods set is_default = false
   where driver_id = v_driver and is_default and id <> p_id;
  update public.driver_payout_methods set is_default = true where id = p_id;
end $$;

-- Archive (remove) a method; a removed default is cleared. -----------------------------------------------------
create or replace function public.archive_payout_method(p_id uuid)
returns void language plpgsql security invoker set search_path = public as $$
begin
  update public.driver_payout_methods set is_default = false, archived_at = now()
   where id = p_id and archived_at is null;
  if not found then
    raise exception 'Payout method not found' using errcode = 'P0002';
  end if;
end $$;

-- Full details for paying the driver: payment admins of the driver's org only. -------------------------------
create or replace function public.payout_method_full_details(p_id uuid)
returns table (id uuid, driver_id bigint, method_type text, account_holder text, routing_number text,
               account_number text, account_type text, payment_handle text)
language plpgsql stable security definer set search_path = public as $$
declare v_org bigint;
begin
  select m.org_id into v_org from public.driver_payout_methods m where m.id = p_id;
  if v_org is null or not public.is_payment_org_admin(v_org) or v_org is distinct from public.current_desktop_org_id() then
    raise exception 'Only payment admins of this organisation can view full payout details' using errcode = '42501';
  end if;
  return query
    select m.id, m.driver_id, m.method_type, m.account_holder, m.routing_number, m.account_number,
           m.account_type, m.payment_handle
      from public.driver_payout_methods m where m.id = p_id;
end $$;

revoke all on function public.payout_method_full_details(uuid), public.set_default_payout_method(uuid),
  public.archive_payout_method(uuid), public.guard_driver_payout_method() from public, anon;
grant execute on function public.payout_method_full_details(uuid), public.set_default_payout_method(uuid),
  public.archive_payout_method(uuid) to authenticated, service_role;
grant execute on function public.payout_routing_number_valid(text) to authenticated, service_role;

commit;
