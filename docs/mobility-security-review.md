# Mobility security review (Day 14)

Date: 2026-12-19. Scope: the mobility features built on Days 1 to 12 (quick rides, shared autos,
parcels, chat, payments), covering the database in `ByPass-Backend`, the `/api/v1/mobility/*` and
`/api/v1/platform/*` routes in `ByPass-Portal`, the `mobility-push` Edge Function and the
repository's CI. Everything was tested against a local Supabase stack. Nothing was run against
production.

## Summary

Six problems were found, and all six are fixed on `feature/day-14`. None of them exposed another
person's data. The access rules (RLS, grants, the API's role and ownership checks) held in every
test. The most serious finding was that **no CI had ever run**, so nothing stopped a broken change
from being merged.

| # | Finding | Severity | Fix |
|---|---|---|---|
| 1 | No GitHub Actions ran: the workflows sit in `ByPass-Backend/.github/workflows`, and GitHub only reads the repository root | High | New root `.github/workflows/ci.yml`: portal, console and Android unit tests, backend repo checks, and pgTAP, API and load tests on a local stack. No secrets needed |
| 2 | No per-account limit on the routes that call Ola Maps (paid per request) or send chat pushes | Medium | Per-account limits: place search 60 a minute and 600 an hour, routes and quotes 20 a minute and 200 an hour, chat 30 a minute. Over the limit returns 429 `rate_limited` with `retryAfter` (`src/lib/mobility/limits.ts`) |
| 3 | `GET /mobility/pilot/earnings` answered any signed-in user with zeros instead of refusing | Low | Returns 403 `role_required` unless the caller has a pilot role |
| 4 | A low-severity advisory in a production dependency of the portal (`minimatch`) | Low | `npm audit fix`; 0 advisories in the portal and console production dependencies |
| 5 | `ByPass-Mobile/Andriod/ByPass/.idea/misc.xml` was tracked although the project rules list it as never-commit (no secrets in it) | Low | Removed from git and added to `.gitignore` |
| 6 | The driver API tests failed 4 of 24: they predated owner MFA and the safer trip-list behaviour | Low | The tests enroll a TOTP factor for the owner and check the new behaviour; 24 of 24 pass |

## What was checked and held

**Codes (pickup OTP, parcel pickup and delivery codes)**
- Codes are 4 digits, stored as bcrypt hashes, and checked only on the server.
- 5 wrong tries lock the code. The correct code is refused while locked. The sender or passenger can
  ask for a new code at most 3 times. So an attacker gets at most 20 guesses out of 10,000, about
  0.2%, and only as the pilot assigned to that trip.
- Every attempt is written to `mobility.audit_log`. Tests: `mobility_flows.test.sql` (parcels) and
  `mobility-api.test.mjs` (codes).

**Parcel tracking links**
- The token is 48 random hex characters, and only its SHA-256 hash is stored. The link expires 24
  hours after the trip ends, and the route is rate-limited per IP.
- The page shows the receiver's first name, never a phone number. It stops showing the pilot's
  position once the parcel is delivered. The delivery code sits in the `#` part of the link, so it
  never reaches the server or its logs.

**Location privacy**
- Pilots' positions are visible only to the passenger or sender of a trip the pilot accepted, and
  only while that trip is open. They are never visible to other pilots or other passengers.
- An offer shows the pilot the pickup and drop, never the passenger's name or phone. Phone numbers
  are masked in chat.
- `account_public` and `vehicle_public` are the only views that bypass RLS, and both filter by
  `shares_trip_with`.
- Positions older than 30 days are deleted every day, and presence expires after a minute.

**Access rules**
- RLS is on for every mobility table. `anon` can't read any table or run any function.
- Signed-in users can write directly only to `saved_places`: their own rows, at most 10.
  Everything else goes through functions that check the caller.
- Every `SECURITY DEFINER` function pins `search_path`. Server-only functions (dispatch tick,
  purges, push queue) can't be called by signed-in users.
- Both storage buckets (pilot documents, parcel photos) are private, with size and type limits.
  Uploads use one-time signed links to the caller's own folder.
- 54 mobility routes refuse a missing API key, a missing token and a forged token.
- The 13 console routes need a platform admin with MFA (aal2).
- A stranger, or a pilot who lost the race, gets 404 or 403 on someone else's trip, quote,
  document, chat or payment. A passenger can't mark their own fare paid or fetch the pilot's QR.
  The payer never sees the commission.

**Dispatch under load**
- 100 pilots and 150 passengers requested and accepted at the same time against the local stack.
- Every pilot was matched exactly once. No request was accepted twice, and no pilot ended up with
  two open trips. There were no 5xx responses. Lost races got 409 or 410.

**Other**
- The `mobility-push` function compares `x-push-secret` in constant time.
- The portal compares API keys by SHA-256 and `timingSafeEqual`.
- CORS is `*`. That is acceptable because the API uses bearer tokens, not cookies.
- Secret scan of every tracked file: none found.

## Not built yet, so not reviewed

- **Payment webhooks.** None exist: payments are cash plus a sample UPI QR that the pilot confirms
  by hand. When Razorpay is added, the webhook must:
  - verify `X-Razorpay-Signature` (HMAC-SHA256 of the raw body) in constant time before parsing;
  - be idempotent on Razorpay's event and payment ids;
  - read the amount from the database fare, never from the client;
  - run only on the server with a secret kept out of the apps.
- **Chat for org trips.** Not built. How org passengers would join is still Sanand's decision.

## Recommendations

1. Move the per-account limits to a shared store (a database table, or a Vercel WAF rate rule)
   before traffic grows. The current limiter lives in each server instance's memory. That is enough
   to stop a single runaway client, but each Vercel instance counts on its own.
2. Decide where the backend deploy workflows should live. They are still in
   `ByPass-Backend/.github/workflows`, where GitHub can't run them. They were left in place on
   purpose: moving them to the root makes production deploys available from the Actions tab, and
   that needs Sanand's approval and the `production` Environment set up first.
3. Make `deno fmt` and `deno lint` blocking in CI once the recovered Edge Function code has been
   formatted. They are advisory for now because they fail on code that predates ByPass.
4. Note that the parcel tracking page shows the pilot's position from accept until delivery. That
   is intended, but it should be mentioned in the privacy notice.

## How to rerun

See "Running the tests locally" in `ByPass-Backend/README.md`. CI runs the same steps on every pull
request into `bypass`.

| Suite | Result on 2026-12-19 |
|---|---|
| Database (pgTAP), fresh stack | 263 / 263 (81 new in `mobility_flows.test.sql`) |
| API (driver + mobility) | 35 / 35 |
| Dispatch load test, 100 pilots / 150 passengers | pass |
| Edge Functions (Deno) | 17 / 17 |
| Portal unit tests, lint, types | 470 / 470, clean |
| Console unit tests, lint, types | 13 / 13, clean |
| Android unit tests | 196 / 196 |
| iOS unit tests (simulator) | 11 / 11 |
