# `urbroute` Supabase recovery

> **Before ByPass.** This report was written for the platform this code base came from, before the
> ByPass rename. Project names and refs below refer to that earlier deployment, not to ByPass
> (`xyizsznonwajgxjrakff`). See the [README](../README.md) for the current setup.

Read-only recovery snapshot for project `mnwsrhrzakuklllphvzv` (`urbroute`),
captured 2026-12-10. No database or Edge Function changes were made remotely.
This is not a snapshot of `routeme-one` (`nvqmvahzoqktvjxpmasd`); the current
CLI account cannot list that project's functions.

## Edge Functions

The project reports six active functions, all with `verify_jwt: true`.

| Deployed slug | Local source | Recovery status |
|---|---|---|
| `assign-trip-drriver` | `supabase/functions/assign-trip-drriver/` | Imported and split into entrypoint, handler, and service modules; local validation/error-handling changes are not deployed. |
| `create_login_entry` | `supabase/functions/create_login_entry/` | Recovered and split into entrypoint, handler, and service modules; local persistence-error handling is not deployed. |
| `create_user` | `supabase/functions/create_user/` | Recovered and split into entrypoint, handler, and service modules; local cleanup/logging changes are not deployed. |
| `send_sms` | `supabase/functions/send_sms/` | Recovered and split into entrypoint, handler, and service modules; local changes are not deployed. |
| `super-responder` | `supabase/functions/super-responder/` | Imported under the live slug. Its geocoding handler is shared with the legacy local `get_location_from_address` route. |
| `trips_notifications` | `supabase/functions/trips_notifications/` | Recovered and split into entrypoint, handler, and service modules. The deployed bundle contained a Firebase service-account JSON file; that credential file was deliberately not imported. |

`get_location_from_address` remains in the repository as a legacy local
function name but is not a deployed slug in this project. The actual live
geocoder slug is `super-responder`.

The assignment function uses the service-role client and takes driver/trip IDs
from the request body. The local handler validates positive integer IDs and
surfaces database errors, but it does not check the caller's organization or
resource-level authorization. JWT verification is enabled at the gateway, but
that is not a substitute for resource-level authorization. Review this function
before deploying future changes; these local changes have not been deployed.

All six live function slugs have local entrypoints. Local refactoring and
validation changes are not deployed, so this repository is not byte-for-byte
identical to production. `trips_notifications` now reads
`FCM_SERVICE_ACCOUNT_JSON_BASE64` as a runtime secret; the GitHub workflow
populates it from the separately configured `FCM_SERVICE_ACCOUNT_JSON` secret.

The Firebase credential was not copied into the repository or retained in the
recovery workspace. Since it was bundled with deployed function source, rotate
the Firebase service-account key and prefer a Supabase runtime secret over a
credential file bundled into function code.

The individual-function Actions dropdown and local function configuration were
updated for `assign-trip-drriver` and `super-responder`; the local-only
`get_location_from_address` alias is excluded from manual and deploy-all
production workflows. Run
`node scripts/sync-workflow-options.mjs --check` to verify the dropdown list.

## Database and Storage

- `database/remote/base-public-schema-catalog.json` contains the live
  `public` schema catalog: 38 relations, 345 columns, 110 constraints, 52
  indexes, 51 RLS policies, 9 functions, 3 triggers, and 14 custom types.
- `database/remote/base-public-schema.sql` is a native `pg_dump` schema-only
  export of `public`, captured from PostgreSQL 17.6. It is suitable as the
  structural portion of a public-schema restore; it does not include table rows,
  cluster roles, Auth/Storage schemas, or Storage objects.
- `database/remote/base-storage-schema.sql` contains Storage schema DDL and
  policies only; it has no Storage object rows or file contents.
- `database/private-export/base-public-data.json` contains all 19 `public`
  base tables (836 rows at capture time). It is local-only, mode `0600`, and
  excluded from Git by `database/private-export/`. Treat it as sensitive
  production data.
- `discovery/storage_buckets.urbroute.json` records bucket metadata only. The
  project has one public `signatures` bucket with no configured file-size cap.
  Stored object bytes were not downloaded.
- Auth-schema records, Storage object metadata, and Storage file contents were
  not exported. Supabase-managed Auth schema DDL was not included. Secret
  values are not readable through the secrets-list API and were not exported.
- `discovery/migration_list.txt` records the remote migration comparison. The
  four migrations currently in this repository have no matching applied
  versions in the `urbroute` project. They are not marked as applied or pushed;
  reconcile them against the captured remote schema before any database
  deployment. Representative changes from each migration are absent from the
  remote schema, including `driver_email_exists`,
  `pull_in_out_history.address`, `drivers.alternate_phone`,
  `profile_change_requests`, `support_tickets`, `support_ticket_messages`, and
  `early_settlement_requests`.

The local Supabase config targets PostgreSQL 17 to match the remote database
(server version 17.6). It also configures the public `signatures` bucket,
matches the remote pooler sizing, TOTP MFA settings, SMS template, and disabled
vector storage. The SQL schema dump was generated with the Supabase CLI and the
reachable Docker Desktop engine.

The database deployment workflow intentionally remains gated: no
`*_remote_baseline.sql` has been created or recorded as applied. The captured
schema dump is a recovery artifact, not a migration baseline. No migrations,
function deployments, or other writes were made to production.

## Configuration and runtime secrets

The local configuration has 13 remaining differences from production. The
sanitized, ignored comparison is in `discovery/config_diff.txt`; credential
values and test-OTP details are redacted. Local Auth URLs and captured email
delivery intentionally remain development-safe. Production Twilio is enabled,
but local SMS delivery remains disabled until its credentials are provisioned;
masked production secrets are not copied into source. No remote configuration
or database changes were made during recovery.

The CLI returned secret names only; it did not expose values. The list includes
`SB_URL`, `SB_SERVICE_ROLE_KEY`, and `SB_ANON_KEY`, which the recovered
Supabase-client functions expect. No geocoding or Twilio names appeared, and
Firebase credentials were present in the deployed bundle rather than listed as
a runtime secret. Verify the runtime configuration before deploying the
geocoder, SMS, or notification functions. GitHub Actions secrets and Supabase
runtime secrets are separate systems.

## Recovery artifacts

- `discovery/functions.remote.json`: deployed function inventory and metadata.
- `discovery/function_secret_names.txt`: secret names only.
- `discovery/migration_list.txt`: local/remote migration comparison.
- `discovery/config_diff.txt`: ignored, sanitized remote configuration diff.
- `discovery/storage_buckets.urbroute.json`: bucket metadata.
- `database/remote/base-public-schema-catalog.json`: public schema catalog.
- `database/remote/base-public-schema.sql`: public-schema DDL dump.
- `database/remote/base-storage-schema.sql`: Storage DDL and policies.
- `database/private-export/base-public-data.json`: sensitive, ignored
  public application rows.
