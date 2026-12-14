# Organization profile, team access and source billing (2026-12-17)

One migration, three additions. All are additive (new nullable columns and a new table); no existing data changes.

1. **Organization profile** on `org`: `time_zone`, `city`, `region`, `country`, `latitude`, `longitude`, `updated_at`.
   The owner sets these in the portal under Settings → Organization profile. The time zone drives trip times, reports
   and pay periods; the city drives the clock and weather on Home (Open-Meteo, free, no key).
2. **Per-feature team access** on `desktop`: `access jsonb`, e.g. `{"dispatch":"edit","billing":"view","pay":"none"}`.
   Levels are `none` / `view` / `edit`. NULL keeps today's behaviour (derived from the `full_*` switches). The portal
   keeps the `full_*` switches in step, so the mobile app and API paths that read them are unaffected. Only the org
   owner can write `desktop` (existing `desktop_update` policy).
3. **`source_billing_profiles`**: one rate profile per contractor (funding) source. RLS: org staff
   (`rls_is_org_staff`); the portal additionally requires Full access to Billing & revenue.

**Before this runs:** the portal works without it. Staff access falls back to the `full_*` switches, the time zone to
`payment_settings.timezone`, location/weather is not shown, and the source billing section says the database update
is pending.

## Apply (needs explicit approval for production)

| Order | Migration | Notes |
|---|---|---|
| 1 | `20261217000100_org_profile_access_and_source_billing` | additive; idempotent; no data changes |

```bash
supabase db query --remote --read-only -f database/deploy/20261217_org_profile_access_billing/verify_readonly.sql   # before: most checks fail
supabase db query --remote --yes -f supabase/migrations/20261217000100_org_profile_access_and_source_billing.sql
supabase db query --remote --read-only -f database/deploy/20261217_org_profile_access_billing/verify_readonly.sql   # after: 11/11 pass
supabase migration repair --status applied 20261217000100
```

Check the last row (`desktop update stays owner-only`) before and after: production has hand-made policies, and if
it fails, staff could edit their own access. Stop and review `desktop` policies if so.

**Rollback:** `database/rollbacks/20261217000100_org_profile_access_and_source_billing.down.sql`. It drops the table
and columns; the portal falls back as described above. Saved access levels, org location and billing profiles are lost.
