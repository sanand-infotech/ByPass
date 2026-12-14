# Migrations and rollback

## Model

- `supabase/migrations/<version>_<name>.sql` is the **only** way schema changes reach a database.
  The version is a timestamp; files apply in version order.
- Supabase records each applied version in `supabase_migrations.schema_migrations`, so a migration
  runs **once** per database. `db push` applies only what is missing.
- Migrations are **immutable once applied anywhere**. To change something, write a new migration.
- Write them **idempotent** (`if not exists`, `create or replace`, `drop … if exists`). A partly
  failed or repeated run is then harmless.
- Each migration has a **manual rollback script**, `database/rollbacks/<version>_<name>.down.sql`.

## Migration history and the deploy gate

Production was first built by hand-run SQL. Its history was reconciled on 2026-12-13/14 with
`supabase migration repair --status applied …`, so every file in `supabase/migrations/` (17 as of
2026-12-14) is recorded remotely and `supabase migration list` shows local = remote.

Deploy workflows anchor their history check on the oldest migration (`scripts/ci/history-anchor.sh`):
`scripts/ci/check-history.py` refuses to deploy unless that version is recorded remotely, and if
production holds any version that is not in this repo.

A schema **baseline** migration is optional. It is only needed to build a fresh database (local or
staging) from scratch with migrations alone. CI database tests instead start from the schema dumps
in `database/remote/`. If you add one with `scripts/pull-remote.sh <ref> --baseline`, name it
`<version>_remote_baseline.sql`, dated before `20261130`. The deploy gate then anchors on it, and
it must be recorded remotely too.

## Production state

**As of 2026-12-13, all 16 migrations in `supabase/migrations` are applied to production**, up to
`20261213000600_portal_email_exists`. [02-database-schema.md](02-database-schema.md#migrations-applied-to-production-supabasemigrations)
lists what each one added.

They went in by hand, in releases, not through the workflow:

| Release folder | Migrations | Applied |
|---|---|---|
| `database/deploy/20261211_rls_hardening` | `20261211000100` to `000300` | earlier; found live on 2026-12-13 |
| `database/deploy/20261213_passenger_access` | `20261213000100`, `000200` | earlier; found live on 2026-12-13 |
| `database/deploy/20261213_portal_feature_sync` | `20261130`, `20261209000100`, `20261211000400`, `20261212000100`, `20261212000200`, `20261213000300` to `000600` | 2026-12-13; `verify_readonly.sql` 22 of 22 `ok` |

`20261209000200` and `000300` were already live from earlier hand-applied SQL.

### Still to do: record the history

Production's `supabase_migrations.schema_migrations` is still **empty**. Until it lists these versions,
`deploy-database.yml` (`supabase db push`) treats every file as pending and would run all 16 again. Before
anyone uses that workflow, record them as applied. This writes only to the history table and changes no
schema or data:

```sh
supabase migration repair --status applied 20261130 20261209000100 20261209000200 20261209000300 \
  20261211000100 20261211000200 20261211000300 20261211000400 20261212000100 20261212000200 \
  20261213000100 20261213000200 20261213000300 20261213000400 20261213000500 20261213000600
supabase migration list   # every version should show in both columns
```

All 17 versions (including `20261215000100`) are now recorded.

### How a hand-applied release runs

1. Read-only pre-check: `supabase db query --remote --read-only -f database/deploy/<release>/verify_readonly.sql`.
2. Compare production with a local build, read-only: triggers, functions and constraints on every table the
   release touches. Production has objects made by hand that no migration contains
   ([02-database-schema.md](02-database-schema.md#objects-in-production-that-no-migration-contains)).
3. With approval, apply one file at a time, in version order, stopping at the first error:
   `supabase db query --remote --yes -f supabase/migrations/<file>.sql`. Wrap each file in
   `begin; … commit;` so a failure leaves nothing half-applied.
4. Run the verify file again. Every row must be `ok = true`.
5. Record the history (`migration repair`, above) and mark the release applied in its README.

**What happened on 2026-12-13.** `20261213000300` failed on its first run with `Not allowed to change review
status from verified to verified`. Production's hand-made guard `guard_driver_review_update()` treated the
migration's backfill as a driver editing a verified row. The file rolled back completely. It now pauses only
those two triggers for its two backfill updates, inside its transaction, and only if they exist. The fix was
tested locally against a copy of the guard, then applied. Migrations 1 to 5 of that release were already in,
and 7 to 9 followed.

## Writing a migration

```sql
-- supabase/migrations/20270105093000_trip_notes.sql
alter table public.trips add column if not exists driver_notes text;

create table if not exists public.trip_notes (
  id bigint generated by default as identity primary key,
  trip_id bigint not null references public.trips (id) on delete cascade,
  org_id bigint not null references public.org (id),
  body text not null,
  created_at timestamptz not null default now()
);
alter table public.trip_notes enable row level security;
drop policy if exists trip_notes_org on public.trip_notes;
create policy trip_notes_org on public.trip_notes
  for select to authenticated using (org_id = public.current_user_org_id());
create index if not exists idx_trip_notes_trip on public.trip_notes (trip_id);
```

Guidelines:
- **Additive first.** Add a column or table, ship app code that uses it, and remove the old one in a
  later migration.
- **Destructive statements need a separate approval and a backup.** That covers `drop`, `rename`,
  `alter … type`, and `not null` on an existing column. Put them in their own migration, never mixed
  with additive changes.
- **Large tables:** add indexes concurrently. `create index concurrently` can't run inside a
  transaction, so give it its own migration file.
- **Every new table** gets RLS and policies in the same file.
- **Test the chain locally** with `supabase db reset`, then run the workflow in `plan` mode.

## Rollback strategy

Roll back by severity, least invasive first:

1. **Forward fix (default).** Write a new migration that corrects the problem and deploy it through the
   pipeline. History stays linear and nothing is lost.
2. **Run the down script.** Used for a migration that is harmful as a whole:
   1. Review `database/rollbacks/<version>_*.down.sql`. Down scripts that drop tables or columns
      **delete data**, so check the pre-apply snapshot and back up first.
   2. Run it in the SQL editor, or with `psql` over the connection string, with approval.
   3. Mark the version reverted, so a later `db push` would re-apply it:
      `supabase migration repair --status reverted <version> --remote=<ref> -p …`.
   4. Delete or fix the migration file in a new commit.
3. **Restore from backup.** For data damage:
   - Supabase takes daily backups on paid plans (Dashboard → Database → Backups).
   - **Point-in-time recovery** is an add-on, and it restores the **whole** database to a moment.
     Coordinate with downtime.
   - The workflow's `pre-apply-schema` artifact holds the schema only, not data. It helps rebuild
     objects, not rows.

Before any production `apply`, confirm in the dashboard that a recent backup exists. For risky
migrations, also run `supabase db dump --data-only -f backup.sql --remote=<ref> -p …` locally, and
store the file outside the repo.
