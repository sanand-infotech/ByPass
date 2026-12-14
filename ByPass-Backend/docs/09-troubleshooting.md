# Troubleshooting and procedures

## Edge Function deploy workflow

| Symptom | Cause | Fix |
|---|---|---|
| `SUPABASE_ACCESS_TOKEN is not set for environment …` | the secret is missing in that GitHub Environment | add it under Settings → Environments |
| `"functions" dropdown is out of date` | a function was added or removed without regenerating | `node scripts/sync-workflow-options.mjs`, commit |
| `verify_jwt would change from X to Y` | `config.jsonc` disagrees with production | set the live value in `config.jsonc`, or re-run with `allow_config_change` if the change is intended |
| `FCM_SERVICE_ACCOUNT_JSON is required` | deploying `trips_notifications` without the Firebase key | add the secret ([07-github-actions.md](07-github-actions.md#secrets)) |
| Lint or type-check warnings | recovered code has known issues | advisory unless `strict_checks` is ticked. Fix the code over time |
| `preflight returned 404` | wrong project ref, or the function name differs from the folder name | check `SUPABASE_PROJECT_REF`. The slug is the folder name |
| 401 at runtime after a deploy | `verify_jwt` changed to `true` for a caller that sends no JWT | redeploy with the previous value |
| 500 at runtime, `undefined` env | a runtime secret is missing in Supabase | `supabase secrets list --remote=<ref>`, then `secrets set` |

## Unified deployment workflow

| Symptom | Cause | Fix |
|---|---|---|
| `Expected exactly one remote baseline migration` | the one-time baseline has not been generated and committed | run **Reconcile Supabase Production Baseline**, review and approve its artifact, then commit the generated migration from the artifact; do not bypass the gate |
| `SUPABASE_PROJECT_ID must be a Supabase project ref` | the configured project value is missing or malformed | set the production project ref as `SUPABASE_PROJECT_ID` |
| `FCM_SERVICE_ACCOUNT_JSON is required for trips_notifications` | the GitHub secret is absent | add the full Firebase service-account JSON as a GitHub secret |
| `edge_functions_secrets_write` permission error | access token cannot update function runtime secrets | use a Supabase token authorized to update Edge Function secrets |
| function list verification fails | a source function was not deployed or its slug differs | review the deploy log and expected slugs in `supabase-deploy.yml` |

## Database workflow

| Symptom | Cause | Fix |
|---|---|---|
| `No baseline migration` | the one-time setup hasn't been done | [08-migrations-and-rollback.md](08-migrations-and-rollback.md#one-time-setup-the-baseline) |
| `Applied remotely but missing from supabase/migrations: …` | someone ran a migration outside the pipeline | `supabase migration fetch --remote=<ref>` (with `SUPABASE_DB_PASSWORD` exported) pulls the missing files. Review them, commit, re-run |
| `Remote migration versions not found in local migrations directory` | same as above | same |
| `Found local migration files to be inserted before the last migration on remote database` | a new file has a version older than one already applied | rename it with a newer timestamp (`supabase migration new` does this) |
| SQL error during `apply` | the statement failed. That migration's transaction rolled back, and earlier ones in the run stay applied | fix with a **new** migration. Check the history in the summary to see where it stopped |
| `password authentication failed` | wrong or rotated `SUPABASE_DB_PASSWORD` | update the secret |
| connection timeouts | IPv6-only direct host from the runner | CLI 3.x uses the pooler by default. Check Network Restrictions in the dashboard allow GitHub's runners |
| validate job: `relation … does not exist` | a migration depends on objects missing from the baseline | re-dump the baseline, or add the missing object in a migration |
| `db push` wants to apply migrations that are already live | production's migration history is empty; everything up to `20261213000600` was applied by hand | record it with `supabase migration repair --status applied …` ([08](08-migrations-and-rollback.md#still-to-do-record-the-history)) |
| `Not allowed to change review status from X to Y` (42501) while a migration updates `driver_documents` or `driver_vehicle_details` | production's hand-made guard `guard_driver_review_update()` treats the migration as a driver | in the migration, pause `trg_guard_driver_documents` / `trg_guard_driver_vehicle_details` around that update only, inside its transaction, as `20261213000300` does ([02](02-database-schema.md#objects-in-production-that-no-migration-contains)) |
| a migration passes locally but fails in production | production has objects made by hand that the local build lacks | compare triggers and functions read-only before the release; copy what you find into `tests/e2e/fixtures/` |

## Local

| Symptom | Fix |
|---|---|
| `docker: command not found` | install Docker Desktop (or Podman), start it, retry |
| `… in supabase/config.toml is no longer supported` | this repo uses `config.jsonc`. Remove any stray `config.toml` |
| port 54321/54322 in use | `supabase stop --all`, or change the ports in `config.jsonc` |
| `functions serve` can't find env vars | pass `--env-file supabase/functions/.env` |

## Procedures

**Hotfix a function in production**
1. Branch.
2. Fix it and test with `functions serve`.
3. Open a PR and get it reviewed and merged.
4. Run Deploy Edge Function → *function* → staging, and test.
5. Run it again for → production (approval).
6. Watch the function's logs in the dashboard for 15 minutes.

**Roll back a function**
1. Check out the last good commit, or revert the commit.
2. Run Deploy Edge Function from that ref: the "Use workflow from" selector, or a branch.
   Function deploys are full replacements, so this restores the previous code.

**Rotate a credential**
1. Create the new value.
2. Update the GitHub Environment secret, or the Supabase function secret.
3. Run a `plan` (database) or a staging deploy (function) to prove it works.
4. Revoke the old value.

**Someone changed the database in the dashboard**
1. Capture the change as a migration: `supabase db diff -f <name> --remote=<ref>` (with `SUPABASE_DB_PASSWORD` exported; needs Docker).
2. Mark it applied: `supabase migration repair --status applied <version> --remote=<ref> -p …`.
3. Commit it.
