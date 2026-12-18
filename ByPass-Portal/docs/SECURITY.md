# Web security: what's in place and how to run it

This covers the ByPass portal at <your-bypass-domain>: the public site, the staff console and the `/api/v1` API used by the mobile apps. Everything here is either in the portal's code or a free (Hobby) Vercel feature. No paid service or new vendor is involved.

## 1. Review findings (December 2026)

| # | Finding | Risk | Status |
|---|---|---|---|
| 1 | **Public forms could send unlimited email.** "Book a demo" emails a confirmation to whatever address is typed in, so it could be used to flood someone's inbox from our domain and damage our mail reputation. "Careers" and password reset had no limit on our side either. | High | **Fixed:** see section 2 |
| 2 | **Open redirect after login.** `/login?next=//evil.example` sent people to another site after signing in, which is a phishing aid. | Medium | **Fixed:** only same-site paths are accepted |
| 3 | **No browser security headers.** Pages could be framed by other sites (clickjacking), and there was no HSTS, nosniff or referrer policy. | Medium | **Fixed:** see section 3 |
| 4 | **No way to block an abusive IP, or to keep the staff console to office networks.** | Medium | **Fixed:** `BLOCKED_IPS` and `CONSOLE_ALLOWED_IPS` (section 4), plus Vercel IP blocking (section 6) |
| 5 | **Every request, public pages included, waited on a Supabase Auth call.** | Speed | **Fixed:** public pages and the mobile API skip it |

Already in good shape (checked, no change needed):

- **Service-role key:** used only in server code marked `server-only`, which fails the build if it reaches the browser.
- **`/api/v1`:**
  - Every route needs the API key and a valid Supabase session token.
  - Keys are compared in constant time.
  - Passenger accounts are refused unless a route opts in.
- **Tracking links:** 192-bit random tokens.
- **Console actions:** server actions check the signed-in user's permissions. Next.js also rejects cross-site server action posts.
- **Database:** row-level security on every table (RLS hardening release), and the database-query tools are admin-only.

## 2. Public forms: one submission per person, and no flooding

This applies to Book a demo (home page), Careers, and password reset (both the portal page and the driver app's `POST /api/v1/drivers/password-reset`). The portal's Forgot password emails a temporary password that replaces the old one, and the next sign-in must choose a new password (`must_change_password` in app_metadata, which only the service role can write). One temporary password per account per minute on top of these caps.

| Layer | What it does | Where |
|---|---|---|
| Already sent, same browser | After a successful send, the form is replaced by "We already have your request / application". | Browser storage plus an http-only cookie |
| Already sent, any browser | **One demo request per email every 30 days.** **One job application per email every 90 days, covering every role:** applying for one role blocks applying for another. Repeats get a friendly message and no email is sent. | Supabase table `public_form_submissions` |
| Per visitor IP | **3 per hour and 10 per day** across the public forms. **Password reset:** 10 per hour, 30 per day per IP, and **5 codes per email per hour**. | Supabase table, so it holds across all Vercel instances |
| Bursts | 2 submissions per minute per IP (3 for password reset), with no database call. | Server memory |
| Bots | A hidden "website" field and a time trap: a form sent under 3 seconds after it was shown "succeeds" for the bot, but nothing is sent. | Form plus server |

**Privacy and storage:**

- The table stores only keyed HMAC-SHA256 hashes of the email and IP, never the values.
- Anonymous and signed-in users have no access to it. Only the portal's server reads and writes it.
- Rows older than 120 days are removed automatically.
- If an email fails to send, the attempt is removed, so the person can try again.

**Change the limits:** edit `src/lib/security/form-policy.ts`.

**Database:** migration `20261216000100_public_form_submissions` in `ByPass-Backend`. Until it is applied, the cookie, memory and bot layers still work. Only the "same email from another browser" and "across instances" checks wait for the table.

## 3. Security headers (every response)

Set in `next.config.ts`:

- **`Strict-Transport-Security: max-age=63072000; includeSubDomains`:** HTTPS only, for two years.
- **`Content-Security-Policy: frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'`:**
  - No framing by other sites.
  - No plugins.
  - Forms and `<base>` can't point elsewhere.
- **Other headers:** `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Cross-Origin-Opener-Policy: same-origin`.
- **`Permissions-Policy`:** camera, microphone, location, payment, USB and topics are off. The portal doesn't use them.
- **`X-Powered-By`:** removed.

A strict `script-src` policy is deliberately not set. It needs a per-request nonce, which makes every page dynamic (slower) and needs testing against the maps. Treat it as a later step.

## 4. IP restriction in the portal (Vercel env vars, free)

Set these in Vercel → Project → Settings → Environment Variables, then redeploy:

| Variable | Effect |
|---|---|
| `BLOCKED_IPS` | Comma-separated IPs or CIDR ranges that get **403 on the whole site and the API**. Example: `198.51.100.7, 203.0.113.0/24`. |
| `CONSOLE_ALLOWED_IPS` | When set, **the staff console and staff sign-in (`/login`, `/reset-password`) only open from these IPs/CIDRs.** The public site, the guide, passenger tracking links and the mobile apps' API (`/api/v1`) stay open, so drivers keep working from anywhere. |
| `FORM_GUARD_SECRET` | Optional secret used for the hashes in section 2. It defaults to the service-role key. |

Before setting `CONSOLE_ALLOWED_IPS`, list every office and VPN address that staff use, or they will be locked out. Leave it empty to turn it off. IPv4 and IPv6 are both supported. The client IP comes from Vercel's own `x-vercel-forwarded-for` / `x-forwarded-for` headers, which Vercel sets itself.

## 5. Speed

- **Session check:** the request proxy no longer calls Supabase Auth for the home page, careers, legal pages, the guide, tracking links or `/api/v1`, which authenticates with its own token. That saves one network round trip per request. Staff pages and sign-in still check the session.
- **IP rules:** read from env vars once and matched in memory, with no network call.
- **Form limits:** touch the database only when a form is actually submitted.

## 6. Vercel Firewall: free (Hobby) settings to switch on in the dashboard

These are dashboard settings, not code, under Vercel → Project → **Firewall**. Hobby includes:

| Feature | Hobby | Recommended setting |
|---|---|---|
| DDoS mitigation | Automatic, all plans | Nothing to do |
| **Attack Mode** | Free, 1, 6 or 24 hours | Turn on only during an attack. It challenges every visitor. |
| **Bot Protection** managed ruleset | Available | Set to **Challenge** (start with **Log** for a day to check traffic) |
| **AI Bots** managed ruleset | Available | **Deny** if you don't want AI crawlers on the site |
| **IP blocking** | Up to 10 entries, CIDR allowed | Block abusive ranges at the edge, before they reach the app |
| **Custom rules** | Up to 3, one of which can be a rate-limit rule (fixed window 10 s to 10 min, keyed by IP, 1,000,000 requests included) | See below |
| OWASP core ruleset, Trusted IPs, Password protection | Not on Hobby (Pro / Enterprise) | Covered in code by sections 2–4 |

Suggested custom rules (3 slots):

1. **Rate limit public form posts:** Request Method is `POST` **and** Request Path is any of `/`, `/careers`, `/reset-password`. Allow 20 requests per 60 s per IP, then **Deny** (429). This stops floods at the edge, before the app runs.
2. **Deny scanner paths:** Request Path starts with `/wp-`, `/.env`, `/.git`, `/phpmyadmin`, `/xmlrpc.php` → **Deny**.
3. **Spare:** for example, Request Path starts with `/login` **and** IP is not any of your office ranges → **Challenge**. Use this as an edge-level alternative to `CONSOLE_ALLOWED_IPS`.

## 7. Further hardening (not done here)

- **Forgot password says when an email has no account.** That's helpful for staff, but it confirms which emails exist. Consider a neutral message.
- **Supabase Auth:** check Authentication → Rate Limits in the Supabase dashboard. Sign-in brute force is limited by Supabase, not by the portal.
- **Map keys:** the Stadia key is public by design. Restrict it to `<your-bypass-domain>` in the Stadia dashboard.
- **HSTS preload:** submit to the HSTS preload list once every subdomain is HTTPS-only. This is hard to undo, so it's left out on purpose.

## Two-step sign-in (MFA)

Office users can add an authenticator app (Supabase TOTP); **organization owners must**. An account with a verified authenticator needs a code on each new sign-in (session `aal2`) before any console page, server action or API:

- `src/proxy.ts` checks the factors from Supabase Auth (`getUser`, not the cookie) and sends `aal1` sessions to `/mfa` (API: 401 `mfa_required`).
- The console layout sends owners without an authenticator to `/mfa/setup`.
- `/api/v1` refuses office-user tokens the same way (`mfa_required`, or `mfa_setup_required` for owners).
- Step-up: changing your password, resetting your authenticator (Settings → Security → Reset authenticator) and turning it off all need a fresh code, checked on the server (`verifyMyTotpCode` in `lib/auth/mfa-server.ts`).
- Email fallback (`lib/actions/mfa-email.ts`): after the password, a 6-digit code emailed to the account address removes the authenticator (owners must then add a new one). Only an HMAC of the code is stored, in the user's `app_metadata.mfa_email_code` (key derived from a server-only secret); it lasts 10 minutes, allows 5 tries, and at most 1 send a minute / 5 an hour. This makes the account's email inbox an alternative second factor.
- Owners can reset a team member's authenticator in Team & Access (lost phone). Owners themselves: a platform admin resets it from the root console (organisation → owner).
- Root console: the platform API (`lib/api/platform-auth.ts`) requires two-step sign-in for **every platform admin** (`mfa_required` / `mfa_setup_required`); the console sends them to its own `/mfa` and `/mfa/setup`. Platform admins can reset any organisation user's authenticator (organisation page → Reset two-step). A platform admin's own lost authenticator is removed in the Supabase dashboard (Authentication → user → MFA factors).

Not covered yet: direct database access with an `aal1` token (Supabase REST/RLS). Closing that needs restrictive RLS policies that require `aal2` for accounts with a verified factor.
