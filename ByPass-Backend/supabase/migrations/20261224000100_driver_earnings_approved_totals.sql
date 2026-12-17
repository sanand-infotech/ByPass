-- Driver earnings: drivers see only APPROVED pay, and only as totals.
-- (UrbanRoutes backend PR #13, adapted for ByPass: rupees when a period has no currency.)
-- Rollback: database/rollbacks/20261224000100_driver_earnings_approved_totals.down.sql
--
-- 1. payment_driver_read_run_items now also requires the line's pay period to be released to drivers
--    (approved, paid or closed). Lines of a draft or merely generated run stay office-only. Installed
--    apps that still read lines keep working, for approved periods only.
-- 2. driver_earnings_summary(): the signed-in driver's approved totals per pay period (trips, earned,
--    paid, unpaid), with no per-trip detail. New app versions read only this.
--
-- Additive and non-destructive: no table, column or data changes; one policy's USING clause is
-- tightened with ALTER POLICY (same name, same command, same roles).

create or replace function public.payment_period_released(p_period_id bigint)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $$
  select exists (
    select 1 from public.payment_periods p
    where p.id = p_period_id and p.status in ('approved', 'paid', 'closed')
  );
$$;

revoke all on function public.payment_period_released(bigint) from public, anon;
grant execute on function public.payment_period_released(bigint) to authenticated, service_role;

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
    and public.payment_period_released(payment_period_id)
  );

create or replace function public.driver_earnings_summary()
returns table (
  period_id bigint,
  label text,
  period_start date,
  period_end date,
  status text,
  currency text,
  trip_count integer,
  total_earned numeric,
  total_paid numeric,
  total_unpaid numeric
)
language sql
stable
security definer
set search_path to 'public'
as $$
  with me as (
    select unnest(public.current_user_driver_ids()) as driver_id
  ),
  lines as (
    select i.payment_period_id, count(*)::integer as trips,
           sum(i.net_amount) as net, sum(case when i.is_paid then i.paid_amount else 0 end) as paid,
           max(i.currency) as currency
    from public.payment_run_items i
    where i.driver_id in (select driver_id from me)
    group by i.payment_period_id
  ),
  extra as (
    -- Driver-level adjustments (no trip) belong to the driver's period total.
    select a.payment_period_id, sum(a.amount) as amount
    from public.payment_adjustments a
    where a.driver_id in (select driver_id from me) and a.trip_id is null and a.is_deleted is not true
    group by a.payment_period_id
  )
  select p.id, p.label, p.period_start, p.period_end, p.status::text,
         coalesce(l.currency, p.currency, 'INR'),
         coalesce(l.trips, 0),
         round(coalesce(l.net, 0) + coalesce(e.amount, 0), 2),
         round(coalesce(l.paid, 0), 2),
         round(greatest(coalesce(l.net, 0) + coalesce(e.amount, 0) - coalesce(l.paid, 0), 0), 2)
  from public.payment_periods p
  left join lines l on l.payment_period_id = p.id
  left join extra e on e.payment_period_id = p.id
  where p.status in ('approved', 'paid', 'closed')
    and (l.payment_period_id is not null or e.payment_period_id is not null)
  order by p.period_end desc;
$$;

revoke all on function public.driver_earnings_summary() from public, anon;
grant execute on function public.driver_earnings_summary() to authenticated, service_role;
