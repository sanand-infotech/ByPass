-- Adds the mileage allowance that `base_fare` covers, so the per-unit rate
-- only starts counting beyond it. Idempotent: safe to re-run.
--
-- Drivers are paid by miles, not by hour and not per trip. The agreed rule is
-- "every 0-5 miles are paid a base rate, then a per mile rate starts to
-- count after the 5 miles". With base_fare = 20, included_distance = 5 and
-- per_unit_rate = 2, a 15 mile trip must pay:
--
--   (15 - 5) * 2 = 20   per-mile portion
--   20 + 20       = 40   total
--
-- Before this column the calculator charged every mile (20 + 15*2 = 50),
-- overpaying $10 per trip. Existing rows default to 0, which preserves their
-- current behaviour, so set the allowance per profile once the client has
-- confirmed the figure.

alter table public.payment_profiles
  add column if not exists included_distance numeric(12,4) not null default 0;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'payment_profiles_included_distance_check'
  ) then
    alter table public.payment_profiles
      add constraint payment_profiles_included_distance_check
      check (included_distance >= 0);
  end if;
end $$;

comment on column public.payment_profiles.included_distance is
  'Distance (in this profile''s distance_unit) already covered by base_fare. '
  'per_unit_rate is charged only on distance beyond this band.';