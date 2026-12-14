# RLS hardening deploy (2026-12-11)

Closes the cross-tenant holes found in the audit (see `docs/11-full-stack-gap-analysis.md`, security findings):
any signed-in account could read every organisation's trips and passengers, grant itself office rights, move
itself to another org, edit other people's rows and self-verify documents. Anyone holding the anon key could
download driver licence images from the private `driver-documents` bucket.

| Step | File | Writes? |
|---|---|---|
| 1 | `01_preflight_readonly.sql` | no; save the output, section C is the policy backup |
| 2 | `../../../supabase/migrations/20261211000100_rls_tenant_isolation.sql` | yes, one transaction |
| 3 | `../../../supabase/migrations/20261211000200_storage_driver_documents_scope.sql` | yes, one transaction |
| 4 | `03_verify_readonly.sql` | no; expect 43 / 0 / 5 / 11 / 5 |
| Undo | `../../rollbacks/20261211000200_*.down.sql` then `../../rollbacks/20261211000100_*.down.sql` | yes |

Stop before step 2 if any section A row is not 0, or if section B is not 0 (those accounts would lose access;
fix their `users` rows first). If the live policies in section C differ from the rollback file, restore from
section C instead of the rollback file.

Apply only these two files. The other pending migrations in `supabase/migrations` are not part of this deploy,
so do not use `supabase db push`, which would apply all of them.

Verified locally (tests/e2e) on a copy of the production schema:
- pgTAP: 38/38;
- portal REST API suite: 23/23;
- apply-then-rollback restores all 122 policies identically;
- the section C backup restores identically;
- the new decline-then-claim test fails on the earlier policy draft.

After applying, check:
- the iOS and Android apps as a real driver: today's trips, a trip run, open trips, documents, earnings;
- portal pages as office staff;
- the desktop admin app login.

## Production status (updated 2026-12-11)

Applied with `supabase db query --remote=<ref> --yes -f <file>`, one file at a time, after read-only pre-checks
showed nothing they create already existed:

| Migration | Applied | Notes |
|---|---|---|
| `20261211000100_rls_tenant_isolation` | yes | this runbook |
| `20261211000200_storage_driver_documents_scope` | yes | this runbook |
| `20261209000200_driver_support` | yes | support tickets, messages, profile change requests, `drivers.alternate_phone` |
| `20261209000300_payment_driver_settlement` | yes | early settlement requests; drivers can read their org's settlement schedule |
| `20261211000300_guard_driver_review_rejected` | yes | drivers can resubmit a rejected document (pgTAP regression test) |
| `20261211000400_driver_payout_methods` | **no** | new payout-details feature; waiting for approval |
| `20261130_driver_email_exists`, `20261209000100_pull_in_out_address` | **no** | not requested yet |

Update 2026-12-13: the three rows marked **no** were applied in `database/deploy/20261213_portal_feature_sync`.

These were applied directly, not through `deploy-database.yml`, so they are not recorded in
`supabase_migrations.schema_migrations`. All of them are re-runnable, but run `supabase migration repair
--status applied <version>` for each before using the workflow, so it doesn't try to apply them again.
