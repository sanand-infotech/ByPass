# Passenger self-service release (2026-12-13)

Lets passengers book, change and cancel their own trips through the portal's `/api/v1/passenger/*` routes, and adds an in-app notifications inbox.

## Order

| Step | What | Where | Skip when |
|---|---|---|---|
| 1 | `apply_all.sql` | Supabase SQL editor | It skips itself (NOTICE "already applied") when both migrations are in place |
| 2 | `verify_readonly.sql` | Supabase SQL editor | Never; every row must show `ok = true` |
| 3 | Set the `FCM_SERVICE_ACCOUNT_JSON_BASE64` secret | `supabase secrets set ... --project-ref <ref>` | It is already set (`supabase secrets list --project-ref <ref>`) |
| 4 | Deploy the `trips_notifications` Edge Function | Actions, "Deploy Edge Function", `trips_notifications`, staging first | Never; without it the inbox stays empty |
| 5 | Deploy the portal | Vercel | Never; the passenger routes live there |

`apply_all.sql` holds both migrations unchanged:

- `supabase/migrations/20261213000100_passenger_trip_access.sql`
- `supabase/migrations/20261213000200_notifications_inbox.sql`

It is generated from them, so edit the migrations rather than `apply_all.sql`. Run either the single file or the two migrations in that order, not both. Running it again is harmless.

## Step 3 matters

The function that is live now reads a bundled `service_account.json`. The repo version reads `FCM_SERVICE_ACCOUNT_JSON_BASE64` and stops at startup without it, which would break every push, including the driver app's. Encode the same Firebase service-account JSON the live function uses:

```sh
base64 -w0 service_account.json   # PowerShell: [Convert]::ToBase64String([IO.File]::ReadAllBytes("service_account.json"))
supabase secrets set FCM_SERVICE_ACCOUNT_JSON_BASE64=<output> --project-ref <ref>
```

`SB_URL` and `SB_SERVICE_ROLE_KEY` are already used by the live function.

## Checks after deploy

- Send one push to a test user, then confirm a new row: `select id, user_id, title, created_at from notifications order by id desc limit 5;`
- A user without a push token now gets a 200 with `{ "pushed": false, "reason": "no_fcm_token" }` and an inbox row, instead of a 500.

## Tests

The pgTAP files `tests/e2e/supabase/tests/passenger_trip_access.test.sql` and `notifications_inbox.test.sql` need the e2e seed and refuse to run anywhere else. Run them on the local stack (Docker and the Supabase CLI):

```sh
tests/e2e/scripts/build-migrations.sh
supabase start --workdir tests/e2e && supabase db reset --workdir tests/e2e
supabase test db --workdir tests/e2e
```

## Undo

Run in this order:

1. `database/rollbacks/20261213000200_notifications_inbox.down.sql`. This one is destructive: it deletes stored notifications.
2. `database/rollbacks/20261213000100_passenger_trip_access.down.sql`

## Status

| Item | State |
|---|---|
| Both migrations | Applied on the project where `verify_readonly.sql` returned 11 of 11 `ok` (2026-12-13). Confirm which project that was. |
| Secret and Edge Function | Not done yet |
| Portal | Not deployed yet |

The migrations were applied directly, so record them before using the deploy workflow:

```sh
supabase migration repair --status applied 20261213000100 20261213000200
```
