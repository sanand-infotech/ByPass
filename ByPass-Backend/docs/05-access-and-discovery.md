# Access, connection and discovery

> **Before ByPass.** This report was written for the platform this code base came from, before the
> ByPass rename. Project names and refs below refer to that earlier deployment, not to ByPass
> (`xyizsznonwajgxjrakff`). See the [README](../README.md) for the current setup.

## What access is needed, and why

| Credential | Where to get it | Needed for | Scope / risk |
|---|---|---|---|
| **Personal access token** | Dashboard → avatar → Account preferences → **Access Tokens** → Generate | Management API: list / download / deploy functions, secret names, auth config, `config diff` | Acts as **you** on **every** project in your account. Give it an expiry. Keep separate tokens for your laptop and for CI |
| **Database password** | Dashboard → Project Settings → **Database** → Reset database password | `db dump`, `migration list`, `db push` (the CLI connects to Postgres as `postgres`) | Full database access. **Resetting it breaks anything that uses the old one**, so ask who else uses it first |
| Project ref | the URL `https://<ref>.supabase.co`, for ByPass `xyizsznonwajgxjrakff` | every command | not secret |
| Service-role key | Project Settings → API | **not needed** by any script or workflow here | bypasses RLS. Only Edge Function secrets should hold it |

Least privilege:
- **Access token.** A classic personal access token reaches every project the user can see. Check the
  Access Tokens page for a narrower token type (organisation- or project-scoped) and prefer it if one
  is offered. Otherwise create a dedicated CI user who is a member of this project's organisation only,
  and generate the CI token as that user.
- **Database password.** Only the migration workflow needs it. The function deploy workflow never receives it.

## Connecting the CLI

```sh
brew install supabase/tap/supabase       # CLI 3.x (these docs were written against 3.5.0)
cd backend
cp .env.example .env                     # fill in; .env is git-ignored
set -a; source .env; set +a              # exports SUPABASE_ACCESS_TOKEN, SUPABASE_PROJECT_REF, SUPABASE_DB_PASSWORD

# Optional: remember the project so --remote can be left out
supabase link "$SUPABASE_PROJECT_REF"
```

CLI 3.x names the target with `--remote=<ref>` (it used to be `--linked` / `--project-ref`).
Database commands also take `--password "$SUPABASE_DB_PASSWORD"`. Commands that change a hosted
project ask for confirmation, or accept `--yes` / `SUPABASE_YES=1`.

Connections from the CLI are TLS-encrypted. For a GUI client (TablePlus, psql), use the connection
string under Project Settings → Database, with SSL mode `require`. Use the **session pooler** string
from networks without IPv6.

## Recovering everything: `scripts/pull-remote.sh`

```sh
scripts/pull-remote.sh "$SUPABASE_PROJECT_REF"              # discovery only (read-only)
scripts/pull-remote.sh "$SUPABASE_PROJECT_REF" --baseline   # + baseline migration (asks before writing history)
```

| Step | Command | Output |
|---|---|---|
| Function list (slug, version, `verify_jwt`, updated) | `supabase functions list --output-format json` | `discovery/functions.remote.json` |
| Function source | `supabase functions download <slug> --use-api` | Functions missing from the repo are added to `supabase/functions/`. Local copies are **never overwritten**; differences go to `discovery/functions.diff.txt` |
| Secret names (never values) | `supabase secrets list` | `discovery/function_secret_names.txt` |
| Auth config, secrets removed | Management API `GET /v1/projects/{ref}/config/auth` | `discovery/auth_config.json` |
| Config drift vs `config.jsonc` | `supabase config diff` | `discovery/config_diff.txt` (git-ignored) |
| Full schema: tables, constraints, indexes, functions, triggers, RLS policies, grants, extensions | `supabase db dump` | `database/remote/schema.sql` |
| Roles | `supabase db dump --role-only` | `database/remote/roles.sql` (git-ignored) |
| Storage policies and buckets | `db dump --schema storage` (+ `--data-only` for the bucket rows) | `database/remote/storage_*.sql` |
| Migration history | `supabase migration list` | `discovery/migration_list.txt` |
| Size and usage reports | `supabase inspect db table-sizes / index-usage / unused-indexes / role-configs / db-stats` | `discovery/inspect_*.txt` |

**Can deployed function code always be recovered?** Usually. `functions download --use-api` unpacks
the deployed bundle. Functions deployed long ago in an older format may come back incomplete. The
script then warns, and the repo copy from `routeme/edge_functions` is the best source.

## Checking that local matches production

1. `discovery/functions.diff.txt` is empty, so the function code matches.
2. `verify_jwt` in `config.jsonc` matches `discovery/functions.remote.json`.
3. `supabase migration list --remote=<ref> -p …` shows every local migration with a remote timestamp,
   and nothing remote-only. CI checks this too (`scripts/ci/check-history.py`).
4. `supabase db diff --remote=<ref>` (with `SUPABASE_DB_PASSWORD` exported) prints nothing beyond managed schemas. This needs Docker:
   it builds a shadow database from the migrations and compares.
5. `supabase config diff --remote=<ref>` shows only intended differences (local-only ports and so on).

## Current recovery state

The accessible production project is `urbroute` (`mnwsrhrzakuklllphvzv`); it is distinct from the
unavailable `routeme-one` project referenced in the original audit. Function inventory, config,
public schema, and Storage schema snapshots are recorded locally. The private public-data export is
git-ignored. Four repository migrations do not match the remote migration history, and no reviewed
baseline is committed yet; production migration deployment must remain blocked until the history is
reconciled. See [10-remote-recovery.md](10-remote-recovery.md).
