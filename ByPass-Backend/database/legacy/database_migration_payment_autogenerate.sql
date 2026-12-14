-- Per-profile opt-in for automatic period generation.
--
-- The org-wide switch already lives on payment_settings.auto_generate (and
-- its schedule in auto_generate_frequency / _weekday / _day_of_month). This
-- adds the profile-level flag so an org can keep some formulas on manual
-- generation while others run unattended.
--
-- Semantics:
--   * Manual "Generate" on Payment Reports calculates EVERY profile. It is an
--     explicit user action, so it honours no per-profile opt-out.
--   * The automatic pass calculates only the profiles flagged here.
--   * Either way, everything written lands in payment_run_items with
--     is_paid = false. Automatic generation never settles a payment, so a
--     person still has to mark it paid.
--
-- Idempotent: safe to re-run. Existing rows default to false, i.e. manual,
-- which preserves today's behaviour until a profile is deliberately opted in.

alter table public.payment_profiles
  add column if not exists auto_generate boolean not null default false;

comment on column public.payment_profiles.auto_generate is
  'Include this profile in unattended period generation. Manual generation '
  'always covers every profile. Generated lines are always unpaid.';

-- Partial index: the automatic pass resolves profiles by flag, and the flag is
-- overwhelmingly false, so a partial index stays tiny.
create index if not exists idx_payment_profiles_auto
  on public.payment_profiles (org_id, id)
  where auto_generate;