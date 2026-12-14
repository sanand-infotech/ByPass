-- Rollback for 20261220000100_platform_org_management.sql. Drops the console's billing, tickets to
-- ByPass and audit data. Organisations that were disabled or deleted become active again, so lift
-- the Supabase Auth bans on their users first (the console's Enable/Restore does that).
begin;
-- Original guard (from 20261209000200_driver_support.sql), without the service-role branch.
CREATE OR REPLACE FUNCTION public.guard_support_ticket_update()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  new.updated_at := now();
  -- Office staff of the ticket's org may change anything.
  if public.current_desktop_org_id() is not distinct from new.org_id
     and public.current_desktop_org_id() is not null then
    if new.status = 'closed' and old.status <> 'closed' then
      new.closed_at := coalesce(new.closed_at, now());
      new.closed_by := coalesce(new.closed_by, 'office');
    end if;
    return new;
  end if;
  -- Drivers (and the message trigger) may only move the status.
  if old.status = 'closed' then
    raise exception 'This ticket is closed' using errcode = '42501';
  end if;
  if new.status not in ('replied', 'closed')
     or new.org_id is distinct from old.org_id
     or new.driver_id is distinct from old.driver_id
     or new.category is distinct from old.category
     or new.subject is distinct from old.subject
     or new.description is distinct from old.description
     or new.trip_id is distinct from old.trip_id
     or new.passenger_id is distinct from old.passenger_id
     or new.details is distinct from old.details
     or new.resolution_note is distinct from old.resolution_note then
    raise exception 'Drivers can only mark a ticket replied or closed' using errcode = '42501';
  end if;
  if new.status = 'closed' then
    new.closed_at := now();
    new.closed_by := 'driver';
  end if;
  return new;
end;
$function$;

drop function if exists public.platform_purge_org(bigint);
drop trigger if exists org_platform_columns_guard on public.org;
drop function if exists public.guard_org_platform_columns();
drop trigger if exists platform_ticket_messages_touch on public.platform_ticket_messages;
drop function if exists public.platform_ticket_message_touch();
drop table if exists public.platform_ticket_messages;
drop table if exists public.platform_tickets;
drop table if exists public.org_invoices;
drop table if exists public.org_billing_plans;
drop table if exists public.platform_audit_log;
alter table public.org drop constraint if exists org_status_check;
alter table public.org
  drop column if exists deleted_at,
  drop column if exists status_changed_at,
  drop column if exists status_reason,
  drop column if exists status;
commit;
