-- Rollback for 20261209000200_driver_support.sql
-- DESTRUCTIVE: deletes all support tickets, ticket messages, profile change requests and
-- drivers.alternate_phone values. Run manually, only with approval, after a backup.
begin;
drop trigger if exists trg_on_support_message on public.support_ticket_messages;
drop trigger if exists trg_guard_support_ticket_update on public.support_tickets;
drop trigger if exists trg_apply_profile_change_request on public.profile_change_requests;
drop table if exists public.support_ticket_messages;
drop table if exists public.support_tickets;
drop table if exists public.profile_change_requests;
drop function if exists public.on_support_message();
drop function if exists public.guard_support_ticket_update();
drop function if exists public.apply_profile_change_request();
alter table public.drivers drop column if exists alternate_phone;
commit;
