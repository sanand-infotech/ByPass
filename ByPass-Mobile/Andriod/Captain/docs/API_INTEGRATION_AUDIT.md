# Android Captain ↔ Portal API integration audit

Date: 2026-12-11 · App branch: `main` (6c414af, PR #5) · Portal: `origin/main` (76d99cd) of `urbanroutes-portal`, deployed on Vercel at `https://www.urbroute.com` (moved from `urbanroutes-portal.vercel.app`) · Supabase project `urbroute` (`mnwsrhrzakuklllphvzv`).

## 1. Architecture

```
Android app ──x-api-key + Supabase JWT──▶ Portal /api/v1/* (Next.js on Vercel) ──user's JWT (RLS)──▶ Supabase Postgres / Storage
     └──────────── Supabase Auth only (sign-in, session refresh, sign-out, change password) ───────────▶ Supabase Auth
```

- Every request carries `x-api-key` (checked against Vercel env `PORTAL_REST_API_KEYS`) and `Authorization: Bearer <Supabase access token>`. `/health` is the only key-only route.
- Responses use one envelope: `{ ok: true, data }` or `{ ok: false, error: { message, code } }`. `PortalApiClient` unwraps it.
- Android uses Supabase directly for **Auth only**. All data goes through the portal, and nothing bypasses an existing portal endpoint.

## 2. Configuration

| Property | Value / source | Status |
|---|---|---|
| `portal.baseUrl` | `https://www.urbroute.com`: the production domain of Vercel project `urbanroutes-portal` (team `urb7`). Use the `www` host: `urbroute.com` answers 308 and a redirect drops the Authorization header | Set in `local.properties` |
| `portal.apiKey` | The single key in Vercel env `PORTAL_REST_API_KEYS` (Production + Preview) | Set in `local.properties` (git-ignored, not printed anywhere) |
| `portal.apiPrefix` | `/api/v1` (default) | OK |
| `supabase.url` / `supabase.anonKey` | Project `urbroute`, the same project the iOS app and the `backend/` repo use | Already set |
| `backend.url` | Not set; must stay unset (see 5.5) | OK |

Values go into `BuildConfig` from `env.properties` (template) and `local.properties` (overrides). Both files are git-ignored, so no key is hardcoded in source. Note: anything in `BuildConfig` can be extracted from the APK. Treat `PORTAL_API_KEY` as a client identifier; real protection comes from the user JWT and RLS.

## 3. Endpoint table

Legend: **K** = API key only, **K+T** = API key + user token, *dispatch* = admin, or a desktop user with full dispatch. "Live" means it was called by the debug build on an emulator signed in as a real driver, and the logged status is shown.

| Method & path | Purpose | Auth | Android | Request / response match | Live |
|---|---|---|---|---|---|
| GET /health | Liveness | K | Helper exists, unused | ✓ | 200 (curl) |
| GET /me | User + driver + vehicles + org | K+T | `AuthRepository` | ✓ | 200 |
| PATCH /me | FCM token, signature | K+T self | `PushTokens`, `DriverSession` | ✓ | not exercised (needs Firebase file) |
| GET /trips | Today / later / history lists | K+T | `TripRepository` (4 uses) | ✓ | 200 |
| GET /trips/:id | One trip | K+T | Helper exists, unused | ✓ | – |
| PATCH /trips/:id | Trip run status, comments, times, mileage, signs | dispatch or assigned driver | `TripRunService` | ✓ field names and status enum | not exercised (writes live trip) |
| POST /trips/:id/claim | Take an open trip | driver | `OpenTripsRepository` | ✓ (409 handled) | not exercised (write) |
| POST /trips/:id/cancel | Decline / release | assigned driver | `OpenTripsRepository` | ✓ | not exercised (write) |
| GET /trips/:id/run-item | Settled line + disputes for a trip | own driver | `TripEarningsRepository` | ✓ | – |
| GET /declined-trips | Open-trip pool | K+T | `OpenTripsRepository` | ✓ (`trip` → `trips` remap) | 200 |
| PATCH /drivers/:id | Telemetry, break, events | self (limited) | `DriverStatusService`, `TripRunService` | ✓ | 200 |
| GET /drivers/runs | Pull-out / pull-in history | self | `ShiftRepository` | **Fixed:** limit 1000 → 200 | 200 |
| POST /drivers/runs | Log pull-out / in | self | `ShiftRepository` | ✓ | not exercised (write) |
| GET /drivers/profile-requests | Profile change requests | self | `SupportBackend` | ✓ | **501** (table not in DB) |
| POST /drivers/profile-requests | Submit change request | self | `SupportBackend` | ✓ | – |
| GET /drivers/documents | Document reviews + vehicle paperwork | self | `DocumentsRepository` | ✓ | 200 |
| POST /drivers/documents | Upload document PNG | self | `DocumentsRepository` | **Fixed:** size cap (see 4.1) | not exercised (write) |
| POST /drivers/documents/change-request | Ask to change a verified document | self | ✓ | ✓ | – |
| POST /drivers/vehicle-details | Save paperwork | self | ✓ | ✓ | – |
| POST /drivers/vehicle-details/change-request | Ask to change paperwork | self | ✓ | ✓ | – |
| GET /drivers/vehicle-details | Paperwork | self | Not needed (included in GET documents) | – | – |
| GET / POST /track-record/:tripId | Trip breadcrumbs | own driver | `TripRunService` | ✓ (single point per POST) | – |
| GET /payment-profiles | Rate cards | K+T | `TripEarningsRepository` | ✓ | 200 |
| GET /driver-earnings | Run items + disputes + totals | self | Earnings, disputes | ✓ | 200 |
| POST /driver-earnings/disputes | Payout query | own trip | `SettlementBackend` | **Fixed:** `confirmedRunItemId` only when > 0 | – |
| GET /driver-earnings/settlements | Schedule + early requests | self | `SettlementBackend` | **Fixed:** fetched once, not twice | 200 |
| POST /driver-earnings/settlements | Early settlement | self | `SettlementBackend` | ✓ | – |
| POST /notifications/trip | Push via edge function | dispatch or driver | `Notifier` | ✓ | not exercised (would notify real users) |
| POST /storage/signatures | Signature PNG | K+T | `TripRunModel` | ✓ | – |
| POST /storage/document-url | Signed document URL | K+T | `DocumentCaptureScreen` | ✓ | – |
| GET /maps/geocode, /maps/reverse-geocode | Ola geocoding | K+T | `Geo.kt` | ✓ | – |
| /maps/autocomplete, /maps/directions, /maps/distance-matrix | Maps helpers | K+T | Not used (optional) | – | – |
| /trips POST, /trips/:id/assign, /declined-trips/:id/resolve, /drivers, /passengers*, /vehicles*, /funding-sources* | Dispatch / admin | dispatch | Correctly not in the driver app | – | – |

**Result:** every path Android calls exists on the portal and uses the right method. Field names, enums and envelope parsing all match. No endpoint the driver app needs is missing, so no new backend API was required.

## 4. Fixes made in the Android app (uncommitted)

1. **Document upload size.** `ui/account/PhotoInput.kt`: images are still PNG (the portal stores `image/png`) but are scaled down until they are ≤ 3 MB. Before, a 2048-px full-quality PNG could exceed the portal's 5 MB limit and Vercel's 4.5 MB request-body limit, which returns a non-JSON 413.
2. **Expired session no longer signs the driver out.** `data/api/PortalApiClient.kt`: on 401 `invalid_supabase_token` / `missing_supabase_token`, the client refreshes the Supabase session once and retries. It only signs out if the retry also fails.
3. **Shift history limit.** `ui/state/ShiftViewModel.kt`: `RANGE_LIMIT` changed from 1000 to 200, because the portal caps `/drivers/runs` at 200.
4. **Duplicate settlements call.** `data/payments/SettlementBackend.kt`: one response serves both the schedule and the early-request list. Verified live: one call instead of two.
5. **Dispute payload.** `data/api/PortalApiFunctions.kt`: `confirmedRunItemId` is sent only when > 0. The portal schema requires a positive number, so a 0 caused a 400.
6. **Build fixes from PR #5.** `TripEarningsMappingTest.kt`: the test fake was missing `fetchRunItemForTrip`, so unit tests did not compile. `ShiftHistoryScreen.kt`: fixed a lint error (`NonObservableLocale`).

Checks after the fixes: `assembleDebug` ✓, `testDebugUnitTest` ✓, `lintDebug` 0 errors. Live on the emulator: sign-in, Home, Trips, Trip history, Account and Earnings all load real data; the only non-200 responses were the two 501s below.

## 5. Open items (not changed; need a decision or a backend change)

1. **Two tables are missing in the live database**, so the portal returns 501:
   - `support_tickets` (support screen);
   - `profile_change_requests` (profile change requests).

   The app shows its "not enabled" state. The migrations exist in `backend/supabase/migrations` but must be applied through the reviewed database workflow. They have not been applied.
2. **Required documents.** The driver has no rows in `driver_documents`, so the app asks for a profile photo, driving licence and RC at every launch. "Skip for now" works. This is expected for a new feature, but existing drivers will all see it after release.
3. **Slow trip history.** `GET /trips?scope=history&limit=500` took about 20 s live. The portal selects about 40 columns with a `passengers(*, users(...))` join and `count: "exact"`. Suggestions:
   - add an index on `trips(org_id, driver_id, trip_date desc)`;
   - use `count: "planned"`;
   - or have Earnings use smaller pages.
4. **Portal authorization gaps** (portal code; RLS not verified):
   - **Trips list:** `GET /trips` lets a driver pass another `driverId` or `unassigned=true`.
   - **Notifications:** `POST /notifications/trip` lets any driver push to any `userId`, or to all users with `userId: 0`. The app currently relies on this for claim/decline alerts; the server should send those itself.
   - **Signatures:** `POST /storage/signatures` has no role check and no `orgs/<orgId>/` path check.
   - **Org-wide lists:** `GET /passengers`, `/drivers`, `/drivers/:id`, `/vehicles` and `/funding-sources` have no role check, so a driver token can read org-wide data, including passenger details.
5. **Dead notification path.** `Notifier.sendViaBackend` posts to `${backend.url}/api/v1/notifications`, which does not exist. It is harmless while `backend.url` is unset; remove it or point it at `/api/v1/notifications/trip`.
6. **Push notifications** need `app/google-services.json` for Android package `com.urbroute.captain`. The Firebase project `routeme-one` currently only has the Flutter packages registered.
7. **Smaller items:**
   - `getPayoutDisputes` downloads 200 run items just to read the disputes.
   - Disputes are capped at 100 with no paging.
   - Breadcrumbs could use the batch `{points:[…]}` form.
   - Unused helpers: `health`, `getTrip`, `getDriverRunItems`, `mapsDirections`.
