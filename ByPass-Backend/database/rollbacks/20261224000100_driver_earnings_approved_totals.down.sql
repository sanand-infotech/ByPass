-- Rollback for 20261224000100_driver_earnings_approved_totals.sql. Drivers can read their pay-run lines of
-- any period again (as before), and the totals function goes away.
begin;
alter policy payment_driver_read_run_items on public.payment_run_items
  using (
    exists (
      select 1 from public.users u
      where u.uuid = auth.uid()
        and u.user_type = 'driver'::user_type
        and u.is_active is not false
        and u.org_id = payment_run_items.org_id
    )
    and driver_id = any (public.current_user_driver_ids())
  );
drop function if exists public.driver_earnings_summary();
drop function if exists public.payment_period_released(bigint);
commit;
