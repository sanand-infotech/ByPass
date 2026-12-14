# GitHub Actions: deployment pipelines and secrets

Seven workflows in `.github/workflows/`.

| Workflow | Trigger | Touches Supabase? |
|---|---|---|
| **Validate** (`validate.yml`) | pushes to `main`, pull requests targeting `main`, and manual (`workflow_dispatch`) | no. Dropdowns in sync, migration names, secret scan, deno fmt / lint / check (advisory) |
| **Validate Supabase Connectivity** (`supabase-validate.yml`) | manual (`workflow_dispatch`) | read-only project, database, and Edge Functions checks |
| **Deploy to Supabase** (`supabase-deploy.yml`) | manual (`workflow_dispatch`) | creates a read-only proposal, then deploys migrations and all production Edge Functions after approval |
| **Deploy Edge Function** (`deploy-edge-function.yml`) | manual (`workflow_dispatch`) | proposes and deploys **one** function after approval |
| **Database Migrations** (`deploy-database.yml`) | manual (`workflow_dispatch`) | `plan`: reads and previews; `apply`: runs pending migrations up to a target after approval |
| **Run Database Query** (`run-database-query.yml`) | manual (`workflow_dispatch`) | previews and executes a bounded read-only `SELECT` after approval |
| **Database tests** (`database-tests.yml`) | pushes to `main` that touch the database, pull requests targeting `main`, and manual | no. Applies migrations to a local Supabase stack and runs `tests/e2e` |

Only **Validate** and **Database tests** run on pushes to `main` and pull requests targeting `main`;
they have no deployment credentials and make no remote changes. Every deployment, migration, and database-query
workflow is started explicitly from **Actions → Run workflow**.

Most jobs write **Run details** and **Step outcomes** tables to the GitHub Actions run summary. The
connectivity workflow instead provides a detailed per-check report and a final PASS/FAIL table.
GitHub collects summaries from all jobs on the run page; workflows also retain their relevant
deployment, migration, query, or connectivity report artifacts.

## Deploy all production backend changes

Start it from **Actions → Deploy to Supabase → Run workflow**; the current environment dropdown
contains only `production`. A push or pull request never deploys Supabase. The workflow first runs validation and a read-only
proposal job. Its summary and 14-day plan artifact show the full SQL of pending migrations, every
function/source file to be deployed, the Supabase config fingerprint, and the runtime secret key that
will be updated (never its value). Only then does the `production` Environment gate the deploy job.
After approval, the workflow rechecks the proposal fingerprint and migration history before its first
mutation. Rejecting/canceling the Environment deployment leaves Supabase unchanged.

The workflow pins and validates Supabase CLI 3.5.0, validates configuration and all Edge Functions,
runs tests, verifies migration history and previews SQL, applies migrations, stores the FCM credential
as a Supabase runtime secret, deploys all tracked production functions, and verifies the live function
list. The legacy local-only `get_location_from_address` alias is skipped.

After the proposal is shown, the production deploy job waits for approval from a required reviewer
configured on the `production` GitHub Environment. Every mutating workflow also checks the selected
Environment's reviewer configuration before any Supabase operation. If reviewers are missing or
GitHub cannot verify them, the job fails closed and makes no changes. The workflow YAML cannot add
reviewers to GitHub repository settings.

**Production migration gate:** before any mutation, the workflow checks remote migration history
against the oldest migration (`scripts/ci/history-anchor.sh`, `scripts/ci/check-history.py`). It
refuses to deploy if that version isn't recorded remotely or if production has versions missing from
`supabase/migrations/`. History is in sync as of 2026-12-14 (see
[08](08-migrations-and-rollback.md#migration-history-and-the-deploy-gate)). Do not remove or bypass
this gate to make a run green. Also configure required reviewers on the `production` GitHub
Environment before running production deployments.

## Validate GitHub-to-Supabase connectivity

Run **Actions → Validate Supabase Connectivity → Run workflow**. The workflow uses
`SUPABASE_ACCESS_TOKEN`, `SUPABASE_PROJECT_ID`, and `SUPABASE_DB_PASSWORD` without printing their
values. It verifies project access through project-scoped read APIs (it does not require the broader
`projects_read` permission to list unrelated projects), runs a fixed `SELECT` with the CLI's
`--read-only` mode, and lists deployed Edge Functions. If `SUPABASE_DB_POOLER_URL` is configured, it
also performs a temporary schema-only PostgreSQL read to validate password authentication; without
that URL, the successful read-only query validates connectivity but not the database password itself.
No migrations, database writes, function deployments, updates, or deletes are performed.

If GitHub's runner reports that IPv6 is unsupported for the direct database endpoint, add the
optional `SUPABASE_DB_POOLER_URL` repository secret from Supabase's **Connect → Connection string**
settings (pooler/IPv4 URI). Its embedded password must match `SUPABASE_DB_PASSWORD`. The workflow
uses the URL only for the temporary read-only schema dump and redacts it from logs/reports.

The Actions job summary includes each operation, sanitized command, PASS/FAIL result, response, and
troubleshooting guidance. A sanitized Markdown report is also retained as an artifact for 14 days.
The workflow fails if any critical validation fails but continues independent checks where possible.

Successful checks prove the target-project read scopes `database_read` and `edge_functions_read`.
They cannot prove `edge_functions_write`, `edge_functions_secrets_write`, or database-write
permissions without attempting a mutation; this workflow deliberately does not test write scopes.

## Deploying one Edge Function

1. **Actions → Deploy Edge Function → Run workflow.**
2. Choose the **function** from the dropdown, and the **environment** (`staging` / `production`).
3. Optional: tick `allow_config_change` (lets `verify_jwt` change) or `strict_checks` (lint and type errors fail the run).
4. **Run.** Production deploys are allowed only from `main`; an approver from the production
   Environment's reviewer list must approve.

What runs:
1. **checks:** the function exists, the dropdown is in sync, `deno lint`, `deno check`, and tests.
2. **proposal:** lists the exact function and shared source files with hashes, desired `verify_jwt`,
   the target project ref, and the live version/status/current `verify_jwt`. It also names the FCM
   runtime secret update where applicable. This job is read-only and requires repository-scoped
   preview credentials before it can request approval.
3. **deploy:** waits on the selected GitHub Environment. After an authorized reviewer approves, it
   verifies that the source fingerprint still matches, checks the live `verify_jwt`, and stops if it
   would change without `allow_config_change`.
4. For `trips_notifications`, sets `FCM_SERVICE_ACCOUNT_JSON_BASE64` in Supabase runtime secrets from
   the GitHub `FCM_SERVICE_ACCOUNT_JSON` secret without adding a credential file to the bundle.
5. Runs `supabase functions deploy <name> --remote=<ref> --use-api` (only that function), then verifies
   its version and CORS preflight. The summary shows version, `verify_jwt`, `updated_at`, commit, and actor.

The dropdown is generated from `supabase/functions/*/index.ts` (folders starting with `_` are shared
code). After adding or removing a function, run `node scripts/sync-workflow-options.mjs` and commit. The
Validate workflow fails until you do.

## Deploying database migrations

1. **Actions → Database Migrations → Run workflow.**
2. **target:** `latest`, or a specific migration. Everything pending **up to and including** it is
   applied, in order. Migrations can't be skipped or reordered: the history is linear.
3. **environment**, and **mode**:
   - `plan` (default) only shows what would run;
   - `apply` shows the plan, then waits for approval before applying.
Production apply runs are restricted to `main`.

What runs:
1. **validate.** Builds a fresh local Postgres, applies the optional baseline and every migration up to the
   target, then runs `db lint`. This proves the SQL is valid and the chain is repeatable. It is skipped,
   with a warning, until the baseline migration exists.
2. **plan** (read-only, before approval):
   1. Checks the preconditions: secrets are set and the history anchor (`scripts/ci/history-anchor.sh`) is found.
   2. Lists the migration history and **refuses to continue if production has versions the repo doesn't**,
      which means a change made outside the pipeline.
   3. Runs `supabase db push --dry-run`. The summary shows **the full SQL of every pending migration**.
      History, dry-run and pending list are saved as an artifact.
3. **apply** (only in `apply` mode): its GitHub Environment approval gate occurs after the proposal.
   After approval it reruns the dry-run and compares the plan fingerprint before making changes.
   It then takes a schema snapshot (`db dump`), runs `supabase db push`, and verifies that no
   migrations remain pending.

Only committed migration files can run. There is no "paste SQL" input, by design. Rollback is in
[08-migrations-and-rollback.md](08-migrations-and-rollback.md).

## Running a database query

1. **Actions → Run Database Query → Run workflow.**
2. The authenticated portal selects the live database, table, columns, and row limit; the workflow
   revalidates that selection against the live database. Run it from the `main` branch.
3. The **Review SQL proposal** job displays and saves the exact SQL without executing it. The query job
   then waits for approval from a required reviewer on the selected GitHub Environment. After approval,
   it checks the SQL hash matches the proposal before invoking `supabase db query`.
   Rejecting/canceling the Environment deployment makes no database change.

The full CLI output is printed in the run log and saved with the submitted SQL as a downloadable
artifact for 7 days. The job summary displays a formatted result table when it fits; large results
remain available in full from the run log and artifact. Query output is visible to people who can read Actions runs; avoid returning
sensitive data or use a restrictive repository access policy. This workflow needs only the
selected environment's `SUPABASE_ACCESS_TOKEN` and project ref (`SUPABASE_PROJECT_ID` for production,
`SUPABASE_PROJECT_REF` for staging); it does not use the database password.

## Environments

Create these in **Settings → Environments**:

| Environment | Protection rules | Secrets |
|---|---|---|
| `staging` | **Required reviewers**; deployment branches restricted to trusted branches | staging project's credentials |
| `production` | **Required reviewers** (1–2 authorized people); **Deployment branches: `main` only**; optional wait timer | production credentials |

Required reviewers on a **private** repository need a paid GitHub plan (Team or Enterprise). On the
free plan, GitHub cannot enforce this approval gate; do not run mutating workflows there unless an
equivalent authorized approval control is in place. Configure required reviewers on **both** target
Environments: workflow YAML attaches the execution job to the Environment, but cannot create its
reviewer rules. Each mutating workflow verifies that at least one reviewer is configured and stops
before any Supabase request if the reviewer rule is absent or the GitHub API check fails. A reviewer
can approve or reject/cancel the pending deployment in Actions. For independent approvals, enable
**Prevent self-review** and **Prevent administrators from bypassing configured protection rules**.

Pre-approval plan jobs must complete before GitHub can request an Environment approval. They therefore
use repository-scoped credentials for read-only planning; credentials attached only to an Environment
are not available to those jobs. Keep the repository restricted to trusted contributors and use
least-privilege preview credentials where supported. The production plan uses the existing
`SUPABASE_ACCESS_TOKEN`, `SUPABASE_PROJECT_ID`, and `SUPABASE_DB_PASSWORD` repository secrets. For
staging, add repository secrets `SUPABASE_STAGING_ACCESS_TOKEN` and
`SUPABASE_STAGING_PROJECT_REF` for Edge Function and database previews, plus
`SUPABASE_STAGING_DB_PASSWORD` for migration planning. The plan includes the project ref and
fingerprints it; if the protected Environment points at a different project, execution stops before
making changes.

Only one Supabase project exists today (production). Two options for staging:
1. **A second Supabase project (recommended).**
   - Create `urbanroutes-staging`.
   - Run `scripts/pull-remote.sh <prod-ref> --baseline` once.
   - Apply migrations to staging with the workflow (`staging` environment, target `latest`).
   - Deploy the functions to staging and set their secrets with test values (a test Firebase project, a Twilio test account).
2. **Supabase Branching** (a paid add-on): a preview database per Git branch.

Until staging exists, leave the `staging` environment without secrets; preview jobs will fail their
repository-secret checks, and protected apply/deploy jobs cannot make changes.

## Secrets

Add the preview credentials under **Settings → Secrets and variables → Actions** as repository
secrets. Execution-only secrets may also be attached to a GitHub Environment; environment secrets
override same-named repository secrets in protected execution jobs. Repository-scoped preview
credentials are available before approval, so restrict repository write access and prefer least
privilege.

| Secret | Needed by | Value |
|---|---|---|
| `SUPABASE_ACCESS_TOKEN` | all Supabase deploy/query workflows | a personal access token of a CI-only Supabase user, with an expiry |
| `SUPABASE_PROJECT_ID` | production previews and deployments | the production project ref (currently `mnwsrhrzakuklllphvzv`) |
| `SUPABASE_PROJECT_REF` | staging Environment execution jobs | the staging project ref |
| `SUPABASE_DB_PASSWORD` | database migration and unified deployment workflows | the database password |
| `SUPABASE_DB_POOLER_URL` | optional validation-only database connection check | complete PostgreSQL pooler URI; its password must match `SUPABASE_DB_PASSWORD` |
| `SUPABASE_STAGING_ACCESS_TOKEN` | staging function/migration previews | staging CI token, repository-scoped |
| `SUPABASE_STAGING_PROJECT_REF` | staging function/migration previews | staging project ref, repository-scoped |
| `SUPABASE_STAGING_DB_PASSWORD` | staging migration preview | staging database password, repository-scoped |
| `FCM_SERVICE_ACCOUNT_JSON` | unified deployment and `trips_notifications` function workflow | the full JSON of a Firebase service account with the FCM API permission |

The Supabase access token must be allowed to deploy Edge Functions and update their runtime secrets
(`edge_functions_secrets_write`). Do not put credential values in workflow YAML, command-line
arguments, or committed env files.

With the GitHub CLI:

```sh
gh secret set SUPABASE_ACCESS_TOKEN    # prompts for the value
gh secret set SUPABASE_PROJECT_ID      # prompts for the project ref
gh secret set SUPABASE_DB_PASSWORD     # prompts for the value
gh secret set FCM_SERVICE_ACCOUNT_JSON # enter securely, never pass as an argument
```

Rules:
- **Never committed.** No secret goes into the repo, a workflow file, or a `run:` line. GitHub masks
  secrets in logs, but don't `echo` them anyway.
- **Function runtime secrets don't belong in GitHub.** `SB_SERVICE_ROLE_KEY`, Twilio and geocoding keys
  live in Supabase (`supabase secrets set`), so CI never sees the service-role key.
- **Rotation:**
  - access token: every 90 days, or immediately when someone leaves;
  - database password: when compromised (reset it in the dashboard, update the secret);
  - FCM key: yearly.
- **Review:** the workflows use `permissions: contents: read`. Third-party actions are pinned to major
  versions; pin them to commit SHAs for stricter supply-chain control.

## Deployment history and failures

- **Actions tab → workflow → runs:** who ran what, when, from which commit, with full logs.
- **Job summaries:**
  - function deploys show the version, `verify_jwt` and timestamp;
  - migration runs show the SQL applied and the history afterwards.
- **Artifacts:** the migration plan, apply logs and pre-apply schema snapshot; database query inputs and outputs.
- **Environments page:** pending approvals and deployment history per environment.
- **Supabase side:**
  - Dashboard → Edge Functions → *function* → Logs / Invocations;
  - `select * from supabase_migrations.schema_migrations order by version` shows what ran, and when.
