# Audit report: UrbanRoutes Supabase backend

> **Before ByPass.** This report was written for the platform this code base came from, before the
> ByPass rename. Project names and refs below refer to that earlier deployment, not to ByPass
> (`xyizsznonwajgxjrakff`). See the [README](../README.md) for the current setup.

Audit date: 2026-12-08. Project ref: `nvqmvahzoqktvjxpmasd` (dashboard name "routeme-one").

This report records **what was actually observed**, how it was observed, and what is still unknown.
Nothing was deployed, migrated or changed in Supabase during the audit.

## 1. Access available during the audit

| Credential | Available? | What it allows |
|---|---|---|
| Project URL + anon (publishable) key | Yes, from the apps' git-ignored config files | Whatever RLS allows anonymous callers. Read-only probes only |
| Personal access token (`SUPABASE_ACCESS_TOKEN`) | **No** | Management API: list or download functions, secret names, auth config, deploy |
| Database password (`SUPABASE_DB_PASSWORD`) | **No** | Schema dump, migration history, `db push` |
| Service-role key | **No**, and it is not needed for any of this | Bypasses RLS. Must never leave the server side |

Everything that needs the two missing credentials is scripted in `scripts/pull-remote.sh`
(see [05-access-and-discovery.md](05-access-and-discovery.md)).

## 2. Method

1. Read every backend artefact in the repos:
   - `routeme/edge_functions` (a Supabase CLI project);
   - `routeme/schema.sql` (a Studio export);
   - `routeme/desktopadmin/database_migration*.sql`;
   - the client code in the Flutter apps, the native apps and the Next.js portal.
2. Called public endpoints with the anon key. All requests were read-only:
   - `GET /auth/v1/settings`;
   - `GET /storage/v1/bucket`;
   - `GET /rest/v1/<table>?select=id&limit=1` (only whether a row comes back; no data was read or stored);
   - `GET /rest/v1/<table>?select=<column>&limit=0` (does the column exist);
   - `OPTIONS /functions/v1/<name>` (CORS preflight: is it deployed, without running its code).
3. Raw results are in `discovery/` (`auth_settings.public.json`, `storage_buckets.anon_visible.json`).

## 3. What exists

### Edge Functions

| Function | Source in repo | Deployed (preflight) | Called by |
|---|---|---|---|
| `create_user` | yes | yes (200) | desktop admin console, portal |
| `create_login_entry` | yes | yes (200) | apps at sign-in |
| `trips_notifications` | yes, but `service_account.json` is missing | yes (200) | admin console, apps |
| `send_sms` | yes | yes (200) | nothing found in any client |
| `get_location_from_address` | yes | **no (404)** | nothing found in any client |

Functions that are deployed but not in any repo cannot be listed without an access token.
`pull-remote.sh` lists them and downloads their code.

### Database: confirmed state of each SQL change

Columns and tables were checked through the REST API (`limit=0` probes).

| Change (file) | In production? | Evidence |
|---|---|---|
| Core 12 tables (`routeme/schema.sql`) | yes | REST returns 200 for each |
| Trip date columns (`database_migration.sql`) | yes | `trips.return_appointment_date` exists |
| Payment tables (`database_migration_payment*.sql`) | yes | `payment_*` tables, `auto_generate`, `included_distance`, `deadhead_amount` exist |
| `pull_in_out_history.lat_lon` (`…_pull_location.sql`) | yes | column exists |
| `pull_in_out_history.address` (`…_pull_address.sql`) | **no** | 400: column missing |
| Driver support: tickets, profile requests, `drivers.alternate_phone` | **no** | tables 404, column 400 |
| Early settlement requests (`…_payment_driver_settlement.sql`) | **no** | table 404 |
| `driver_email_exists()` RPC (`edge_functions/.../20261130_…sql`) | **no** | RPC 404. The driver apps' password-reset check depends on it |
| `update_trip_route()` RPC | unknown | documented only as a comment in `schema.sql`. No client calls it |

The unapplied changes are now versioned migrations in `supabase/migrations/`. They run only
through the gated database workflow.

### Auth

From the public `/auth/v1/settings` endpoint:
- Providers: **email** and **phone** are enabled. All OAuth providers are off.
- **Sign-ups are open** (`disable_signup: false`), and **email sign-ups are auto-confirmed** (`mailer_autoconfirm: true`).

### Storage

The anon key can see one bucket: **`signatures`**. It is **public**, takes PNG only and has no size limit.
Private buckets don't appear to anonymous callers, so the full list needs `pull-remote.sh`.

### Row Level Security (behaviour seen by an anonymous caller)

- **No rows visible:** `users`, `trips`, `passengers`, `drivers`, `org`, `vehicles`, `desktop`,
  `login_history`, `pull_in_out_history`, `trips_cancelled_by_users`, `funding_sources`, and every
  `payment_*` table plus `trip_payout_disputes`.
- **Rows visible:** **`trip_routes`**.
- The policies on the core tables are not in any repo. They will be recovered by the schema dump.

## 4. Security findings (ranked)

These are findings, not changes. Each fix needs your approval and goes through a migration or a function deploy.

1. **`create_user` has no caller authorisation in its code.** It creates auth users and `users`,
   `drivers`, `passengers` or `desktop` rows with the service-role key, for whatever `user_type`
   and permission flags the request body contains, including `desktop` with `full_*` rights.
   - If the gateway's `verify_jwt` is on, any signed-in user can call it, and sign-ups are open (finding 3).
   - If `verify_jwt` is off, anyone on the internet can call it.
   - **Fix:** check in the function that the caller is a desktop admin of the same org. Confirm `verify_jwt`.
2. **`trip_routes` is readable without signing in.** This is GPS route data for trips.
   - **Fix:** an RLS policy limited to the trip's org, driver and passenger.
3. **Open sign-up with email auto-confirm.** Anyone holding the anon key can create a confirmed
   account. That key ships inside every app, so it is public.
   - The Flutter driver app (`routeme/user/.../Auth/sign_up.dart`) and the desktop admin console
     (`desktopadmin/.../sign_up_controller.dart`) do call `auth.signUp`, and so does `create_user` for
     drivers and desktop users. Disabling sign-ups would break all three.
   - **Fix (needs a product decision):**
     - Either keep sign-up open and make sure a self-registered account gets no data access until an
       admin links it (RLS on `users` / `drivers` / `desktop` already hides rows; the dump will confirm it);
     - or move every account creation to `auth.admin.createUser` inside `create_user`, then disable public sign-up.
   - Turn email confirmation back on in either case.
4. **`trips_notifications` sends pushes for any caller.**
   - With `userId <= 0` it notifies every user of a given `user_type` in a given org.
   - **Fix:** authorise the caller, and limit broadcast to desktop users of that org.
5. **`send_sms` is a test function, deployed and unused.** It texts "helllo im twillio tester" to any
   number and bills Twilio for it.
   - **Fix:** delete it from the project, with approval (`supabase functions delete send_sms`).
6. **`create_login_entry` trusts `userId` and `orgId` from the request body.** Login history can be forged.
   - **Fix:** take the user from the JWT.
7. **The public `signatures` bucket.** Anyone with the URL can read passenger signatures. This is
   sensitive for a medical-transport service.
   - **Fix:** a private bucket with signed URLs. Needs app changes.
8. **Minor issues:**
   - CORS is `*` everywhere.
   - Method-not-allowed answers with 201 instead of 405.
   - `create_user` builds passwords with `Math.random()` and returns them in the response.
   - Two functions fail a strict type check (`catch (error)` used as `Error`). They still deploy.

Credentials found on disk: an Apple key (`AuthKey_*.p8`) sits in `source-code/`, outside any git
repo. Keep it out of git. Every `.gitignore` in `backend/` already excludes `*.p8`.

## 5. Unknown until `pull-remote.sh` runs

- RLS policies, grants, triggers, functions, views, extensions and indexes as deployed (the full schema dump).
- `verify_jwt` and the version of each deployed function, and any function not in the repo.
- The names of the function secrets that are set.
- The full auth config: SMTP, rate limits, OTP, redirect URLs.
- Private storage buckets and their policies.
- Whether any migration history already exists in `supabase_migrations.schema_migrations`.
- Whether the deployed function code matches the repo (`discovery/functions.diff.txt`).
