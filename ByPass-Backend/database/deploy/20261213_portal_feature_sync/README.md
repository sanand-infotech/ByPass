# Portal feature sync release (2026-12-13)

Brings production up to the schema that the portal on `main` already expects. The portal tolerates every missing piece (it hides features or falls back), so nothing breaks before this runs, but these features stay off until it does:

- vehicle paperwork per vehicle, with assignment history
- dispatch rules, trip history (`trip_events`), and no-show and billing columns
- tracking links, notification templates, shift patterns
- per-vehicle odometer history and full-day Track Record
- driver payout methods
- Forgot password in the portal: without `portal_email_exists` it falls back to sending the code without checking the account first

## What production is missing

Checked read-only on 2026-12-13 with `verify_readonly.sql`: 1 of 21 checks passed (before migration 9 and its check were added). Production records no migration history (`supabase_migrations.schema_migrations` is empty), because earlier releases were applied by hand.

| Order | Migration | Notes |
|---|---|---|
| 1 | `20261130_driver_email_exists` | listed as "not requested yet" in the RLS release |
| 2 | `20261209000100_pull_in_out_address` | `pull_in_out_history.address` |
| 3 | `20261211000400_driver_payout_methods` | listed as "waiting for approval" in the RLS release |
| 4 | `20261212000100_pull_in_out_vehicle_odometer` | `pull_in_out_history.vehicle_id` and odometer functions; needs step 2 |
| 5 | `20261212000200_driver_location_history` | full-day Track Record |
| 6 | `20261213000300_vehicle_paperwork_and_assignments` | per-vehicle paperwork; backfills today's assignments as open periods |
| 7 | `20261213000400_dispatch_rules_and_trip_history` | `dispatch_settings`, `trip_events`, `trips.no_show_at`, billing columns |
| 8 | `20261213000500_notifications_tracking_shifts` | tracking links, templates, shift patterns, claim identifiers |
| 9 | `20261213000600_portal_email_exists` | the portal's Forgot password sends a code only to an active portal (desktop) account |

Already applied, so don't run them again: `20261209000200`, `20261209000300`, `20261211000100` to `000300`, and `20261213000100`/`000200` (passenger release).

Migrations 6 to 8 were first numbered `20261213000100` to `000300` on `feature/mediroutes-inspired-features`. They were renumbered to follow the passenger release, which took those numbers on `main`.

## Steps

1. **Pre-check (read-only).** Run `supabase db query --remote --read-only -f database/deploy/20261213_portal_feature_sync/verify_readonly.sql`. Rows that are already `true` belong to migrations you can skip.
2. **Apply, one file at a time and in order** (same method as the RLS release):
   ```sh
   supabase db query --remote --yes -f supabase/migrations/<file>.sql
   ```
   Every file is idempotent, so a re-run completes a half-applied state rather than duplicating it.
3. **Verify.** Run step 1 again. Every row must show `ok = true`.
4. **Record history**, so the deploy workflow doesn't try to apply them again:
   ```sh
   supabase migration repair --status applied 20261130 20261209000100 20261209000200 20261209000300 \
     20261211000100 20261211000200 20261211000300 20261211000400 20261212000100 20261212000200 \
     20261213000100 20261213000200 20261213000300 20261213000400 20261213000500 20261213000600
   ```
5. **Deploy the portal** from `main` after merging `feature/production-db-sync` (portal repo). No new Vercel environment variables are needed.

Then check:
- in the Android and iOS apps, as a real driver: today's trips, a trip run, documents and vehicle paperwork, shift pull-out and pull-in;
- in the portal: Trips (history tab), Vehicles, Track Record, Reports, Settings > Dispatch rules.

## Production-specific notes

- `current_user_vehicle_ids()` already exists live. Its live definition skips inactive vehicles, and migration 6 now does the same, so applying it changes nothing.
- The rollback of migration 6 keeps that function, because `payment_profiles.payment_driver_read_profiles` depends on it.
- `driver_vehicle_details` has the unique key `(org_id, driver_id)`. Migration 6 replaces it with `(org_id, driver_id, vehicle_id)`.
- Production also has a hand-applied guard, `guard_driver_review_update()`, on triggers `trg_guard_driver_documents` and `trg_guard_driver_vehicle_details`. It is in no migration. It treats every caller who is not office staff as a driver, so the first run of migration 6 failed on a verified row (`Not allowed to change review status from verified to verified`) and rolled back. Migration 6 now pauses those two triggers, if present, for its two backfill updates only, inside its transaction. `tests/e2e/fixtures/zz_guard_driver_review_update.sql` copies the guard into the local stack so the tests see it.

## Tests run

On the local e2e stack (production schema snapshot plus all 15 migrations):
- pgTAP: 111 tests passed.
- Each pending migration re-run on top of itself: all succeeded.
- For migrations 6 to 8: rollback, then re-apply: succeeded.
- `verify_readonly.sql`: 22 of 22 `ok`.
- The portal's API and browser checks passed against this schema.

## Undo

Run the rollbacks in `database/rollbacks/` in reverse order. `20261213000300_*.down.sql` keeps one paperwork row per driver, so back up `driver_vehicle_details` and `driver_documents` first. The rollbacks for payout methods, location history, trip history and dispatch rules, and tracking and templates drop their tables, and the data in them with it.

## Status

| Item | State |
|---|---|
| Migrations 1 to 9 | **Applied to production on 2026-12-13.** Migration 6 failed once (see the notes above), was fixed, and then applied. `verify_readonly.sql` afterwards: 22 of 22 `ok`. Guard triggers enabled. |
| Migration history repair | Not done. Run step 4 before anyone uses `deploy-database.yml`, or `db push` will try every file again. |
| Portal deploy | Not done |
