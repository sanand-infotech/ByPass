-- Day 12: payments. The pilot marks a fare collected (cash or UPI), the payer sees it paid at once, the root
-- console records refunds and other corrections, and pilots see their earnings.
-- Rollback: database/rollbacks/20261230000100_mobility_payments.down.sql

-- 1. Admin corrections follow the payment's life (the Day 3 version allowed any change, e.g. refunding a fare that
--    was never paid):
--      due        -> collected, waived, disputed
--      collected  -> refunded, disputed
--      disputed   -> collected, refunded, waived
--      refunded, waived: final
--    A reason is always required, the row is locked, and the change is in the audit log with the admin.
create or replace function mobility.admin_set_payment(p_admin uuid, p_payment_id bigint, p_status mobility.payment_status, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old mobility.payment_status;
begin
  if coalesce(btrim(p_note), '') = '' then raise exception 'reason_required'; end if;
  select p.status into v_old from mobility.payments p where p.id = p_payment_id for update;
  if not found then raise exception 'not_found'; end if;
  if not (
    (v_old = 'due' and p_status in ('collected', 'waived', 'disputed'))
    or (v_old = 'collected' and p_status in ('refunded', 'disputed'))
    or (v_old = 'disputed' and p_status in ('collected', 'refunded', 'waived'))
  ) then
    raise exception 'invalid_state';
  end if;
  update mobility.payments
  set status = p_status,
      note = left(btrim(p_note), 500),
      collected_at = case when p_status = 'collected' then coalesce(collected_at, now()) else collected_at end,
      collected_by = case when p_status = 'collected' then coalesce(collected_by, p_admin) else collected_by end
  where id = p_payment_id;
  insert into mobility.audit_log (actor_id, actor_kind, action, entity, entity_id, detail)
  values (p_admin, 'admin', 'payment_status', 'payment', p_payment_id::text,
          jsonb_build_object('from', v_old, 'status', p_status, 'note', left(btrim(p_note), 500)));
end
$$;
revoke all on function mobility.admin_set_payment(uuid, bigint, mobility.payment_status, text) from public, anon, authenticated;
grant execute on function mobility.admin_set_payment(uuid, bigint, mobility.payment_status, text) to service_role;

-- 2. The payer hears about it: collected ("paid") and refunded. Same outbox and 10-minute expiry as trip pushes.
create function mobility.on_payment_status()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rupees text := to_char(new.amount_paise / 100.0, 'FM999999990.00');
  v_data jsonb := jsonb_strip_nulls(jsonb_build_object(
    'type', 'payment', 'payment_id', new.id, 'request_id', new.request_id, 'booking_id', new.booking_id));
begin
  if new.status = old.status then return new; end if;
  if new.status = 'collected' then
    perform mobility.queue_push(new.payer_id, 'Payment received',
      'Rs ' || v_rupees || ' paid. Thank you for travelling with ByPass.', v_data, now() + interval '10 minutes');
  elsif new.status = 'refunded' then
    perform mobility.queue_push(new.payer_id, 'Refund recorded',
      'ByPass recorded a refund of Rs ' || v_rupees || '.', v_data, now() + interval '10 minutes');
  end if;
  return new;
end
$$;
revoke all on function mobility.on_payment_status() from public, anon, authenticated;

create trigger payments_notify
after update of status on mobility.payments
for each row execute function mobility.on_payment_status();

-- 3. Earnings for the signed-in pilot between two times (by when the fare was collected). Runs as the caller, so
--    RLS limits it to their own payments. Net = collected fares minus ByPass's commission.
create function mobility.my_earnings(p_from timestamptz, p_to timestamptz)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'trips', count(*) filter (where p.status = 'collected'),
    'gross_paise', coalesce(sum(p.amount_paise) filter (where p.status = 'collected'), 0),
    'commission_paise', coalesce(sum(p.commission_paise) filter (where p.status = 'collected'), 0),
    'net_paise', coalesce(sum(p.amount_paise - p.commission_paise) filter (where p.status = 'collected'), 0),
    'cash_paise', coalesce(sum(p.amount_paise) filter (where p.status = 'collected' and p.method = 'cash'), 0),
    'upi_paise', coalesce(sum(p.amount_paise) filter (where p.status = 'collected' and p.method = 'upi_qr'), 0),
    'due_count', count(*) filter (where p.status = 'due'),
    'due_paise', coalesce(sum(p.amount_paise) filter (where p.status = 'due'), 0),
    'refunded_paise', coalesce(sum(p.amount_paise) filter (where p.status = 'refunded'), 0)
  )
  from mobility.payments p
  where p.pilot_id = (select auth.uid())
    and coalesce(p.collected_at, p.created_at) >= p_from
    and coalesce(p.collected_at, p.created_at) < p_to
$$;
revoke all on function mobility.my_earnings(timestamptz, timestamptz) from public, anon;
grant execute on function mobility.my_earnings(timestamptz, timestamptz) to authenticated;

-- 4. Listing a person's payments, newest first, and the console's list by status.
create index if not exists payments_payer_created_idx on mobility.payments (payer_id, created_at desc);
create index if not exists payments_pilot_created_idx on mobility.payments (pilot_id, created_at desc);
create index if not exists payments_status_created_idx on mobility.payments (status, created_at desc);
