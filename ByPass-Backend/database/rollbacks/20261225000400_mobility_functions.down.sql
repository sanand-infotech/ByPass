-- Rollback for 20261225000400_mobility_functions.sql. Removes the pg_cron jobs and every function added by
-- that migration. Tables and data are kept (they belong to parts 1 to 3).
begin;
select cron.unschedule(jobname) from cron.job where jobname in ('mobility-expire-presence', 'mobility-purge-positions');
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'mobility' and p.proname in (
      'make_point', 'require_account', 'require_role', 'require_approved_pilot', 'new_secret', 'check_code',
      'ensure_thread', 'add_participant', 'close_thread', 'set_presence', 'onboard', 'add_role_for', 'add_role',
      'update_profile', 'pilot_save_onboarding', 'pilot_add_document', 'pilot_submit', 'admin_review_pilot',
      'admin_review_document', 'admin_set_role_status', 'set_availability', 'ping', 'publish_ride', 'book_seats',
      'finish_ride_if_done', 'cancel_booking', 'start_ride', 'cancel_ride', 'pickup_booking', 'drop_booking',
      'no_show_booking', 'create_request', 'dispatch_request', 'dispatch_tick', 'my_offers', 'accept_offer',
      'reject_offer', 'require_near', 'arrived_pickup', 'start_request', 'arrived_drop', 'complete_request',
      'cancel_request', 'new_code', 'collect_payment', 'admin_set_payment', 'mask_phone_numbers', 'send_message',
      'mark_read', 'create_ticket', 'add_ticket_message', 'admin_reply_ticket', 'expire_presence', 'purge_positions')
  loop
    execute format('drop function %s', f.sig);
  end loop;
end $$;
commit;
