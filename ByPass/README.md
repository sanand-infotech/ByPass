# ByPass root console

The console Sanand's platform team uses to run every ByPass organisation:

- **Overview**: all organisations and today's trips (India time).
- **Organisations**: list them, and create one together with its owner's sign-in for the ByPass portal
  ("Managed by Sanand" or "Portal only"). The owner's temporary password is shown once; they must
  change it at first sign-in.
- **All trips**: trips in every organisation, filtered by date, organisation and status.
- **Book a trip**: book for any organisation, for an existing passenger or a new one.

## How it fits

The console has no business logic and no service-role key. It signs the user in with Supabase and
calls the portal's platform API (`ByPass-Portal`, `/api/v1/platform/*`) from its server with:

- `x-api-key`: one of the portal's `PORTAL_REST_API_KEYS` (server-only env, never sent to the browser);
- `Authorization: Bearer <the user's Supabase access token>`.

The portal checks the key, the session and the `platform_admins` table (migration
`20261219000100_platform_admins`), then does the work with the same trip and account rules as the
portal itself. An account that isn't a platform admin is refused.

## Platform admins

Platform admins are added by hand, with the service role (for example in the Supabase SQL editor):

```sql
insert into public.platform_admins (user_id, note)
select id, 'Sanand platform team' from auth.users where email = '<their email>';
```

## Environment

See `.env.example`:

| Variable | Where it comes from |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | the ByPass Supabase project (same as the portal) |
| `BYPASS_PORTAL_URL` | the portal's URL, no trailing slash |
| `BYPASS_PORTAL_API_KEY` | one of the portal's `PORTAL_REST_API_KEYS` |

## Commands

```bash
npm ci
npm run dev        # http://localhost:3300
npm test           # unit tests (node --test)
npx tsc --noEmit && npx eslint src
npm run build
```

On Vercel, create a separate project with **Root Directory** `ByPass`.
