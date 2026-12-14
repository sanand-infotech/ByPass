# Urbroute Dispatch — web portal

Next.js rewrite of Urban Route's dispatch console and public site, replacing
the Flutter Web `desktop_admin` app in `routeme/desktopadmin`. Same Supabase
backend (`routeme-one` project) — the Flutter driver and rider apps are
untouched.

## Stack

Next.js 16 (App Router, Turbopack), TypeScript, Tailwind v4, shadcn/ui,
Supabase (`@supabase/ssr`), TanStack Table/Query, Recharts, react-hook-form +
zod, nodemailer.

## Getting started

```bash
npm install
cp .env.example .env.local   # fill in the real values — see below
npm run dev
```

### Environment variables for UTR

| Variable | Used for |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase client (browser + server) |
| `NEXT_PUBLIC_STADIA_MAPS_API_KEY` | Map tiles (Map Overview, Track Record — not yet built) |
| `NEXT_PUBLIC_MAP_GEOCODE_API_KEY` | Address geocoding |
| `SMTP_*` | Careers form email (`/careers`) — server-side only, never exposed to the client |
| `URB_ROUTE_SUPABASE_DB_POOLER_URL` | Server-only TLS PostgreSQL pooler URL for live schema discovery; must use the urbroute project's pooler and a read-only database role |
| `URB_ROUTE_SUPABASE_PROJECT_ID` | Server-only Supabase project ref; checked against the pooler username to prevent connecting to the wrong project |
| `GITHUB_APP_ID` | Server-only GitHub App ID used to create short-lived installation tokens |
| `GITHUB_APP_PRIVATE_KEY` | Server-only GitHub App private key; configure with newline characters preserved or escaped as `\n` |
| `GITHUB_APP_INSTALLATION_ID` | Server-only installation ID for the App installed on `routedriveme-debug/urbroute-backend` |

The database query tool is available to organization administrators at
`/database-query`. It reads database, table, and column options live; it only
allows bounded `SELECT` requests (up to 100 rows). The portal never receives
GitHub or database credentials in browser code. It dispatches the protected
`run-database-query.yml` workflow, which prepares an exact proposal and waits
for an authorized GitHub Environment reviewer before running the query.
Query output is stored as a restricted GitHub Actions artifact for seven days
and is accessible to repository readers.

To enable the tool:

1. Configure the `URB_ROUTE_*` and `GITHUB_APP_*` values as server-side
   environment variables in the portal hosting provider. Never use a
   `NEXT_PUBLIC_` prefix for these values.
2. Use a Supabase pooler URL for the `urbroute` project. Its username must end
   with `.<project-ref>`; the application confirms that the project ref matches
   `URB_ROUTE_SUPABASE_PROJECT_ID`.
3. Use a database role with only the catalog visibility and `SELECT`
   permissions required for the inspected tables. The workflow itself also
   executes each query in a read-only transaction.
4. Install the GitHub App only on `routedriveme-debug/urbroute-backend` with
   Actions read/write permission. Configure required reviewers on the
   production GitHub Environment; execution fails closed if no required
   reviewers are configured.

Real values for the Supabase keys live in `routeme/user/api-keys.json` in
this monorepo. The SMTP credential is the same Brevo account the Flutter app
used — see the note in `src/lib/email/send-career-application.ts` about
rotating it, since it was previously shipped in a client-side bundle.

## What's built vs. placeholder

Done, wired to live Supabase data:
- Auth (email/password login, session-aware routing, access-denied state)
- App shell (sidebar, theme, user menu)
- **Home** dashboard
- Public site: **/**, **/careers** (working application form), **/terms**,
  **/privacy** (both stubs — no real legal text has been drafted)

Everything else in the console sidebar (Trips, Schedule, Map Overview, Track
Record, Payments, Drivers, Vehicles, etc.) is a placeholder route so nothing
404s while it's ported from the Flutter app screen by screen. See
`src/components/app-shell/nav-data.ts` for the full nav, and
`src/components/shared/coming-soon.tsx` for the placeholder.

## Key architectural notes

- **No row-level security on the core tables** (trips, drivers, passengers,
  vehicles, ...) — this carries over from the Flutter app; see the comment
  in `routeme/desktopadmin/database_migration_payment.sql`. `org_id`
  filtering is the only tenant boundary. Every server-side data query must
  go through `requireCurrentUser()` / `getCurrentUserResult()`
  (`src/lib/auth/current-user.ts`) to get the signed-in user's `orgId` —
  never trust a client-supplied org id.
- `src/lib/supabase/database.types.ts` is **hand-authored**, not generated —
  there's no DB password / access token available yet to run
  `supabase gen types`. Reconcile against real generated types once one is
  possible, rather than discarding this file (it also carries doc-comments
  ported from the Dart app and SQL migrations).
- Row types in that file must stay `type X = {...}`, not `interface X {...}`
  — using `interface` breaks Supabase's structural type inference for
  `.select()` results (silently collapses every query's row type to
  `never`). See the file's header comment.
