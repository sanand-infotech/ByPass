-- Rollback for 20261230000100_mobility_payments.sql. Payments, their statuses and the audit log are kept.
drop index if exists mobility.payments_status_created_idx;
drop index if exists mobility.payments_pilot_created_idx;
drop index if exists mobility.payments_payer_created_idx;
drop function if exists mobility.my_earnings(timestamptz, timestamptz);
drop trigger if exists payments_notify on mobility.payments;
drop function if exists mobility.on_payment_status();

-- The Day 3 admin_set_payment, as it was.
create or replace function mobility.admin_set_payment(p_admin uuid, p_payment_id bigint, p_status mobility.payment_status, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_status not in ('disputed', 'refunded', 'waived', 'collected') then raise exception 'invalid_state'; end if;
  if coalesce(btrim(p_note), '') = '' then raise exception 'reason_required'; end if;
  update mobility.payments set status = p_status, note = p_note where id = p_payment_id;
  if not found then raise exception 'not_found'; end if;
  insert into mobility.audit_log (actor_id, actor_kind, action, entity, entity_id, detail)
  values (p_admin, 'admin', 'payment_status', 'payment', p_payment_id::text, jsonb_build_object('status', p_status, 'note', p_note));
end $$;
revoke all on function mobility.admin_set_payment(uuid, bigint, mobility.payment_status, text) from public, anon, authenticated;
grant execute on function mobility.admin_set_payment(uuid, bigint, mobility.payment_status, text) to service_role;
