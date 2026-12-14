# Local development

## Tools

| Tool | Install | Used for |
|---|---|---|
| Supabase CLI ≥ 3.5 | `brew install supabase/tap/supabase` | everything |
| Docker Desktop (or Podman) | docker.com | the local Supabase stack (Postgres, Auth, Storage, Edge Runtime) |
| Deno 2 | `brew install deno` | lint and type-check functions, editor support |
| Node ≥ 18 | already used by the portal | `scripts/sync-workflow-options.mjs` |

As of this audit, the Supabase CLI and Deno are installed on this Mac, and Docker is not.

## Run the stack

```sh
cd backend
supabase start                 # Postgres 15, Auth, REST, Storage, Studio (http://127.0.0.1:54323)
supabase status                # local URL, anon and service-role keys (local test keys only)
```

The local database is built by applying `supabase/migrations/` in order, then `seed.sql`. Until
the **baseline migration** exists (see [08-migrations-and-rollback.md](08-migrations-and-rollback.md)),
the later migrations fail on an empty database because they alter tables that only production has.
Create the baseline first.

## Edge Functions locally

```sh
cp supabase/functions/.env.example supabase/functions/.env   # fill in test values; git-ignored
supabase functions serve --env-file supabase/functions/.env  # hot reload, all functions
# For trips_notifications, set FCM_SERVICE_ACCOUNT_JSON_BASE64 to a test Firebase service-account JSON encoded as base64.

curl -i -X POST http://127.0.0.1:54321/functions/v1/create_login_entry \
  -H "Authorization: Bearer <local anon key from supabase status>" \
  -H "Content-Type: application/json" -d '{"userId":1,"orgId":1,"latLon":"0,0"}'
```

- Point `SB_URL` and `SB_SERVICE_ROLE_KEY` at the **local** stack, never at production.
- Don't test `trips_notifications` or `send_sms` against real tokens or phone numbers: they reach real people.

Checks (CI runs the same ones):

```sh
deno lint supabase/functions
deno check supabase/functions/<name>/index.ts
node scripts/sync-workflow-options.mjs --check
```

## Database changes

```sh
supabase migration new add_trip_notes        # supabase/migrations/<timestamp>_add_trip_notes.sql
# write idempotent SQL (if not exists / or replace / drop … if exists), RLS included
supabase migration up                        # apply to the local database
supabase db reset                            # rebuild local from scratch: proves the chain works
supabase db lint                             # plpgsql checks
# write database/rollbacks/<timestamp>_add_trip_notes.down.sql
node scripts/sync-workflow-options.mjs       # adds it to the migration dropdown
```

Or make the change in local Studio and capture it with `supabase db diff -f add_trip_notes`.

## Environment variables

| File | Holds | Committed? |
|---|---|---|
| `.env` (from `.env.example`) | `SUPABASE_ACCESS_TOKEN`, `SUPABASE_PROJECT_REF`, `SUPABASE_DB_PASSWORD` for the CLI | **never** |
| `supabase/functions/.env` (from `.env.example`) | function runtime secrets for `functions serve` | **never** |
| `supabase/config.jsonc` | local stack and function settings. Secrets only as `env(NAME)` references | yes |
| GitHub Environment secrets | the CI credentials ([07-github-actions.md](07-github-actions.md)) | stored in GitHub |
| Supabase function secrets | runtime secrets in the cloud (`supabase secrets set`) | stored in Supabase |

`trips_notifications` reads `FCM_SERVICE_ACCOUNT_JSON_BASE64` from the function environment; do not
add a Firebase credential file to the function directory or commit it.
