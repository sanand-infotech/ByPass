# Backend architecture

UrbanRoutes is a non-emergency medical transport platform: dispatch, drivers, passengers and
driver pay. This repository's recovered production snapshot is Supabase project `urbroute`
(`mnwsrhrzakuklllphvzv`, PostgreSQL 17.6). A separate project named `routeme-one` appears in the
earlier audit but is not accessible to the current CLI account. Verify each client application's
configured Supabase URL before assuming it uses `urbroute`. Server-side APIs and business logic live
in the portal (`urbanroutes-portal` on Vercel, `/api/v1/*`); the earlier plan for a separate Vercel
backend in this repository was dropped. Supabase Edge Functions remain for the callers that use them.

```
 Clients                                      Services
 ───────                                      ────────
 Driver apps / Flutter apps ─────────────────► Supabase Auth + PostgREST + Storage
     │                                          Auth, Postgres/RLS, migrations
     ├── direct CRUD under RLS                   │
     ├── function calls ───────────────────────► Edge Functions (create_user, send_sms, ...)
     │                                          │
     └── REST API (/api/v1/*) ─────────────────► Portal on Vercel (urbanroutes-portal)
                                                ├─ APIs, business logic, server-only service role
 Portal web UI ──────────────────────────────► ├─ Supabase (user session, RLS)
                                                └─ SMTP, Ola Maps, Twilio, Firebase
```

## How requests are authorised

- Clients only hold the **anon key** (public by design) and the signed-in user's **JWT**.
- **Data access** goes through PostgREST, so **RLS policies are the security boundary**. The helper
  functions `current_user_org_id()` and `current_desktop_org_id()` limit rows to the caller's
  organisation (`org_id` on almost every table).
- **Privileged operations** run in Edge Functions with the service-role key, which stays server-side
  only. Each function must authorise its caller itself. Today they don't (see [00-audit-report.md](00-audit-report.md)).

## Data model in one paragraph

- An `org` (customer organisation) owns everything.
- `users` holds a profile per auth user (`uuid` = `auth.users.id`, with `user_type`
  `desktop | driver | passenger`) and links to a role table: `desktop`, `drivers` or `passengers`.
- `trips` belong to an org, a passenger, a driver and a funding source. A trip is one-way or round
  (`trip_type`, `trip_way`, legs A/B), and its status runs `pending → started → pickedUp →
  dropping → droppedOff → completed | cancelled`.
- Drivers log shifts in `pull_in_out_history` and record GPS in `trip_routes`.
- The **payment** subsystem computes driver pay per period:
  - `payment_settings` / `payment_profiles` (rates);
  - `payment_periods` / `payment_run_items` (pay runs);
  - `payment_adjustments` and `payment_audit_log`;
  - `trip_payout_disputes` (driver queries).

Details: [02-database-schema.md](02-database-schema.md).

## This repository

```
backend/
  supabase/                 Supabase CLI project (source of truth from now on)
    config.jsonc            local stack + per-function settings (CLI 3.x format)
    functions/<name>/       Edge Functions
    functions/_shared/      code shared by functions (CORS headers)
    migrations/             versioned SQL, applied in timestamp order by the DB workflow
    seed.sql                local seed data (empty)
  database/
    reference/              Studio export of the core tables (historical, partial)
    legacy/                 hand-run SQL from desktopadmin, kept for history
    rollbacks/              manual "down" scripts, one per migration
    remote/                 schema dumps written by scripts/pull-remote.sh
  discovery/                pull-remote.sh output (git-ignored)
  scripts/                  pull-remote.sh, sync-workflow-options.mjs, ci/ helpers
  .github/workflows/        push/PR validation; all deploy, migration, and query workflows
                            require manual workflow_dispatch
  docs/                     this documentation
```

Only the `urbroute` production Supabase project is configured. Staging requires a separate Supabase
project and environment secrets (see [07-github-actions.md](07-github-actions.md#environments)).
Migration history is in sync with production (see [08](08-migrations-and-rollback.md)).
