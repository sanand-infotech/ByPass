# ByPass backend

Version-controlled Supabase backend for **ByPass by Sanand**: database migrations, rollbacks, Edge
Functions, database tests and the GitHub Actions that deploy them. The ByPass Supabase project is
`xyizsznonwajgxjrakff`.

Server-side APIs and business logic live in the **portal** (`ByPass-Portal`, `/api/v1/*` on Vercel),
not in this repository. Supabase provides auth, Postgres (with RLS as the data boundary), Storage,
and the Edge Functions below. Clients:
- the ByPass mobile apps, Android and iOS (`ByPass-Mobile/`);
- the client organisation portal (`ByPass-Portal/`);
- the ByPass root console run by Sanand (`ByPass/`, planned).

## Bootstrapping a new ByPass database

`database/deploy/bypass_bootstrap/build.sh` assembles, in order, the base public schema
(`database/remote/base-public-schema.sql`), the fixtures for objects that predate migrations
(`tests/e2e/fixtures/*.sql`) and every file in `supabase/migrations`, into
`database/deploy/bypass_bootstrap/out/` (git-ignored). No rows are included. Apply them to an
empty project in that order, then record the migrations with `supabase migration repair`.
The ByPass project was set up this way on 2026-12-14, followed by
`20261218000100_bypass_india_defaults` (INR, km and Asia/Kolkata as column defaults).

## Status (2026-12-14)

| Area | State |
|---|---|
| Database | Base schema plus all migrations in `supabase/migrations` are applied to the ByPass project and recorded (`supabase migration list`: local = remote) |
| Edge Functions | Not deployed to the ByPass project yet. Six functions are production candidates; `get_location_from_address` is a legacy local alias, excluded from deploys |
| CI/CD | The repository-root workflow `.github/workflows/ci.yml` runs on pushes and pull requests to `bypass` and `main` (see Workflows). The deploy and query workflows in this folder's `.github/workflows` are manual-only, and GitHub doesn't load them from here |
| Secrets | `SUPABASE_ACCESS_TOKEN`, `SUPABASE_PROJECT_ID`, `SUPABASE_DB_PASSWORD`; deploying `trips_notifications` also needs `FCM_SERVICE_ACCOUNT_JSON` |
| Environments | Production only. Staging needs a separate Supabase project and its own secrets |

## Layout

```
supabase/            Supabase CLI project: config.jsonc, functions/, migrations/, seed.sql
database/            rollbacks/ (one down script per migration), deploy/ (hand-applied release
                     runbooks), remote/ (schema dumps from pull-remote.sh), backups/,
                     reference/ (Studio export), legacy/ (pre-migration hand-run SQL, history only)
tests/e2e/           database tests (pgTAP) and API tests against a local Supabase stack
scripts/             pull-remote.sh (recover from production), sync-workflow-options.mjs,
                     deploy-edge-functions.sh, ci/ (workflow helpers and their tests)
.github/workflows/   validate, database-tests, deploy-database, deploy-edge-function,
                     supabase-deploy, supabase-validate, run-database-query
docs/                documentation (below)
```

`discovery/` is written by `scripts/pull-remote.sh` and is git-ignored.

## Workflows

| Workflow | Trigger | What it does |
|---|---|---|
| CI (`/.github/workflows/ci.yml`, repo root) | push/PR to `bypass` and `main` | job `backend-checks`: workflow dropdowns in sync, migration names, CI helper tests, secret scan, Edge Function fmt/lint/check (fmt/lint advisory for now). Job `backend`: Edge Function tests, local Supabase stack, pgTAP, portal build, API tests, dispatch load test. Also portal, console and Android unit tests |
| Validate, Database tests | push/PR to `main` | the older copies of the checks above. GitHub only reads workflows from the repository root, so these never ran; `ci.yml` replaces them |
| Database Migrations | manual | `plan` previews, `apply` runs pending migrations up to a target after approval |
| Deploy Edge Function | manual | deploys one function after approval |
| Deploy to Supabase | manual | migrations plus all production functions, after a read-only proposal and approval |
| Validate Supabase Connectivity | manual | read-only checks of credentials, database and functions |
| Run Database Query | manual | bounded read-only `SELECT` after approval (used by the portal's database-query page) |

Deploys check remote history against the oldest migration (`scripts/ci/history-anchor.sh` and
`scripts/ci/check-history.py`) and refuse to run if production has versions this repo doesn't.

## Running the tests locally

Everything runs against a local Supabase stack (project id `bypass-e2e`, API on port 55321),
never against production. From `ByPass-Backend`:

```sh
tests/e2e/scripts/build-migrations.sh          # copy migrations and fixtures into tests/e2e
supabase start --workdir tests/e2e
supabase db reset --workdir tests/e2e          # fresh data: the API tests need it
supabase test db --workdir tests/e2e           # pgTAP: RLS, grants, dispatch, payments, parcels
deno test supabase/functions                   # Edge Function unit tests
```

The API tests and the load test call the portal. Start it against the local stack (in
`ByPass-Portal`, with `.env.local` pointing at `http://127.0.0.1:55321`,
`PORTAL_REST_API_KEYS=e2e-local-portal-key` and `MOBILITY_LOCAL_ROUTES=straight-line`, which
avoids Ola Maps calls) on port 3100, then:

```sh
export E2E_PORTAL_URL=http://127.0.0.1:3100 E2E_PORTAL_API_KEY=e2e-local-portal-key
export E2E_SUPABASE_URL=http://127.0.0.1:55321
export E2E_SUPABASE_ANON_KEY=... E2E_SUPABASE_SERVICE_ROLE_KEY=... E2E_JWT_SECRET=...   # from `supabase status --workdir tests/e2e`
node --test tests/e2e/api/                                        # driver and mobility API tests
LOAD_PILOTS=30 LOAD_PASSENGERS=40 node tests/e2e/load/dispatch-load.mjs
```

- Run pgTAP **before** the API tests, or reset in between: the API tests write data that two of
  the older pgTAP checks don't expect.
- The API tests and the load test refuse to run against anything but `127.0.0.1`/`localhost`
  (the driver API suite also allows a dedicated staging project with `E2E_ALLOW_REMOTE=staging`).
- Seed users share the password `E2e-Local-Only-1` (local only). The org owner needs MFA, so the
  tests enroll a TOTP factor; TOTP is enabled in `tests/e2e/supabase/config.jsonc`.

## Adding a migration

1. Add `supabase/migrations/<YYYYMMDDHHMMSS>_<name>.sql` (idempotent where possible) and
   `database/rollbacks/<same>.down.sql`.
2. Add a test in `tests/e2e/supabase/tests/` when it changes access rules.
3. Open a pull request into `bypass`; the CI workflow must pass.
4. After merge, run **Database Migrations** (`plan`, then `apply`) from `main`.
   If a migration is ever applied by hand, record it with
   `supabase migration repair --status applied <version>` so history stays in sync.

## Documentation

| | |
|---|---|
| [01 Architecture](docs/01-architecture.md) | components, request flow, data model |
| [02 Database schema](docs/02-database-schema.md) | tables, keys, payment subsystem, every migration in production |
| [03 Edge Functions](docs/03-edge-functions.md) | inventory, secrets, adding a function |
| [04 Auth](docs/04-auth.md) | providers, flows, identity → data mapping |
| [05 Access and discovery](docs/05-access-and-discovery.md) | credentials, connecting, recovering schema and code |
| [06 Local development](docs/06-local-development.md) | tools, local stack, functions, migrations |
| [07 GitHub Actions and secrets](docs/07-github-actions.md) | workflows, environments, secrets |
| [08 Migrations and rollback](docs/08-migrations-and-rollback.md) | writing migrations, hand-applied releases, rollback |
| [09 Troubleshooting](docs/09-troubleshooting.md) | errors and runbooks |
| [10 Remote recovery](docs/10-remote-recovery.md) | how the base schema was recovered into this repo (before ByPass) |
| [00 Audit](docs/00-audit-report.md), [11 Gap analysis](docs/11-full-stack-gap-analysis.md) | historical reports (written before the ByPass rename) |

## Ground rules

- **No secrets in git**: no `.env` files, keys, service accounts or `.p8` files. `.gitignore` and
  the Validate workflow enforce this.
- **Schema changes only through migrations**, never the SQL editor in production.
- **Push and pull-request workflows validate only.** Deploys, migrations and queries need a
  deliberate **Run workflow**, from `main`, approved through the `production` Environment.
- **The service-role key is server-only**: Supabase function secrets and the portal's server
  environment on Vercel. Never in a client app, the repo, or a log.
