# Authentication and authorisation

## Observed configuration

From `GET /auth/v1/settings` (public endpoint), saved in `discovery/auth_settings.public.json`.

| Setting | Value |
|---|---|
| Email provider | enabled |
| Phone provider | enabled (the SMS provider is not visible publicly) |
| OAuth providers (Apple, Google, …) | all disabled |
| Sign-ups | **open** (`disable_signup: false`) |
| Email auto-confirm | **on** (`mailer_autoconfirm: true`) |
| Phone auto-confirm | off |

The full configuration (SMTP, OTP length and expiry, rate limits, redirect URLs, JWT expiry) needs
the Management API. `scripts/pull-remote.sh` saves it with secret fields removed to
`discovery/auth_config.json`, and `supabase config diff --remote=<ref>` compares it with
`supabase/config.jsonc`.

## Flows used by the clients

| Flow | Who | How |
|---|---|---|
| Email + password sign-in | drivers, desktop users | `auth.signInWithPassword` |
| Self sign-up | Flutter driver app, desktop admin console | `auth.signUp` |
| Account created by an admin | all user types | `create_user` Edge Function (service role) |
| Phone accounts | passengers | `auth.admin.createUser({ phone })` in `create_user` |
| Password reset | drivers | email OTP. The native apps first call `driver_email_exists()` (not deployed yet) |
| Session refresh | all | supabase client refresh tokens; rotation is on in the local config |

## How identity maps to data

- The JWT `sub` is `auth.users.id`, which equals `users.uuid`.
- The `users` row carries `org_id` and `user_type`.
- The role row (`drivers` / `desktop` / `passengers`) links back by `uuid`.
- RLS helper functions (in production, from the payment migrations):
  - `current_user_org_id()`: the caller's org;
  - `current_user_driver_ids()`, `current_user_vehicle_ids()`: the caller's driver and vehicle ids;
  - `current_desktop_org_id()`, `is_payment_org_admin()`: desktop scope and the admin check.
- `desktop.full_passenger / full_vehicle / full_driver / full_dispatch` are permission flags used by
  the admin console.

## Rules for new work

- Every new table gets `enable row level security` and explicit policies in the same migration.
  Scope them by `org_id` through the helper functions.
- Edge Functions that use the service role must:
  1. read the caller from the `Authorization` header (`supabase.auth.getUser(jwt)`);
  2. load the caller's `users` row;
  3. check `user_type`, `org_id` and permission flags;
  4. refuse otherwise.

  Never trust ids in the request body.
- The service-role key and the JWT secret never go into a client, a frontend env var
  (`NEXT_PUBLIC_*`), a log line, or a CI log.

## Changing auth settings

Auth settings are **not** deployed by CI. A wrong push can lock every user out. Change them in the
dashboard, or with `supabase config push --remote=<ref>` after reviewing
`supabase config diff --remote=<ref>`, and only with approval.
