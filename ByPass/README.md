# ByPass root console

The console Sanand's platform team uses to run every ByPass organisation:

- **Overview**: all organisations and today's trips (India time).
- **Organisations**: list them, and create one together with its owner's sign-in for the ByPass portal
  ("Managed by Sanand" or "Portal only"). The owner's temporary password is shown once; they must
  change it at first sign-in.
- **All trips**: trips in every organisation, filtered by date, organisation and status.
- **Book a trip**: book for any organisation, for an existing passenger or a new one.
- **Organisation page** (Organisations → Manage):
  - rename it, or change its city, time zone or service model;
  - **disable / enable** it: every sign-in of the organisation (portal, driver and rider apps) is
    blocked in Supabase Auth and refused by the portal; nothing is deleted;
  - **delete / restore** it (soft delete: hidden, sign-ins blocked, data kept), and **erase** a deleted
    one for good after typing its name (all of its rows and sign-ins, in one transaction);
  - set a **temporary password** for any of its people (shown once, must be changed at next sign-in)
    or **email a reset code** (portal staff and drivers);
  - its **billing plan**, invoices and an activity log of everything done from the console.
- **Tickets**: questions organisations send to ByPass from the portal's *Ask ByPass* page, and
  drivers' tickets to their office, from every organisation. Reply, close and reopen.
- **Billing**: what Sanand charges each organisation (monthly fee + per completed trip beyond the
  included ones + GST). Issue a month's invoices, print them, mark them paid or void.
- **My password**: change your own console password.

## How it fits

The console has no business logic and no service-role key. It signs the user in with Supabase and
calls the portal's platform API (`ByPass-Portal`, `/api/v1/platform/*`) from its server with:

- `x-api-key`: one of the portal's `PORTAL_REST_API_KEYS` (server-only env, never sent to the browser);
- `Authorization: Bearer <the user's Supabase access token>`.

The portal checks the key, the session and the `platform_admins` table (migrations
`20261219000100_platform_admins` and `20261220000100_platform_org_management`), then does the work with the same trip and account rules as the
portal itself. An account that isn't a platform admin is refused.

## Platform admins

Platform admins are added by hand, with the service role (for example in the Supabase SQL editor):

```sql
insert into public.platform_admins (user_id, note)
select id, 'Sanand platform team' from auth.users where email = '<their email>';
```

Two-step sign-in is required for every platform admin: after the password, the console asks for a code
from an authenticator app (`/mfa`), and on the first sign-in it shows a QR code to set one up
(`/mfa/setup`). The portal's platform API enforces this on every call. If a platform admin loses their
phone, remove their factor in the Supabase dashboard (Authentication → Users → the user → MFA factors);
they set it up again at the next sign-in. With the old phone still working, they use My password → Reset
authenticator instead (a current code, then a new QR code); changing the password also asks for a code.
Organisation users' authenticators are reset from the
organisation page (Reset two-step).

## Environment

See `.env.example`:

| Variable | Where it comes from |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | the ByPass Supabase project (same as the portal) |
| `BYPASS_PORTAL_URL` | the portal's URL, no trailing slash |
| `BYPASS_PORTAL_API_KEY` | one of the portal's `PORTAL_REST_API_KEYS` |
| `BYPASS_INVOICE_FROM_NAME`, `_ADDRESS`, `_GSTIN` | optional: Sanand's details on invoices; with a GSTIN the title is "Tax invoice" |

## Commands

```bash
npm ci
npm run dev        # http://localhost:3300
npm test           # unit tests (node --test)
npx tsc --noEmit && npx eslint src
npm run build
```

On Vercel, create a separate project with **Root Directory** `ByPass`.
