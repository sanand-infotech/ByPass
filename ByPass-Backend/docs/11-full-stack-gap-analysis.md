# UrbanRoutes full-stack gap analysis (portal · Android · iOS · backend)

> **Before ByPass.** This report was written for the platform this code base came from, before the
> ByPass rename. Project names and refs below refer to that earlier deployment, not to ByPass
> (`xyizsznonwajgxjrakff`). See the [README](../README.md) for the current setup.

Date: 2026-12-11. Sources:
- Portal: `urbanroutes-portal` `origin/main` (76d99cd), plus the route list of the live production build (Vercel, 9 h old).
- Mobile: `urbanroutes-mobile` `main` (ff25013).
- Backend: `backend` (1ee5c4b), with the live schema catalog captured 2026-12-10.
- Live checks: the Android emulator and iOS simulator signed in as driver 45 against production, using read-only screens only.

## 1. Integration map

```
                    ┌────────────── Supabase Auth (email/password, JWT) ──────────────┐
Portal web UI ──server actions──▶ Supabase DB (service: user session, org_id filters)   │
Portal /api/v1 ◀── x-api-key + user JWT ── Android (all data) / iOS (documents only)     │
Portal /api/v1 ──user JWT (RLS)──▶ Supabase DB / Storage                                 │
iOS ──supabase-swift, user JWT (RLS)──▶ Supabase DB / Storage (everything except documents)
Portal + iOS ──▶ Edge Function trips_notifications ──▶ FCM          (Android: via portal /notifications/trip)
Portal ──▶ Edge Function create_user (driver onboarding / invites)
```

The same workflow takes different security paths depending on the app:
- **iOS** relies on table RLS (Row Level Security in the database).
- **Android** relies on the portal's route checks, then RLS.

Any RLS gap therefore affects iOS directly (see §5).

## 2. Portal (web) — what really exists

| Area | Admin UI in the live portal | Driver API (`/api/v1`) | Notes |
|---|---|---|---|
| Driver profile and details | ✅ view, edit, create (invite via `create_user`) | `GET /me`, `GET/PATCH /drivers/:id` | Deactivating a driver is REST-only |
| Driver signature and document viewing | ❌ no page shows documents, vehicle paperwork or signatures | `GET/POST /drivers/documents`, `/storage/document-url` | |
| Document verification and approval | ❌ nothing sets `verified` / `change_approved` | change-request endpoints | The workflow cannot complete |
| Profile correction requests | ❌ no approve/reject | `GET/POST /drivers/profile-requests` | Tables not live (501) |
| Shift history / management | ✅ Reports → runs, login history; map overview; driver status card | `GET/POST /drivers/runs`, `PATCH /drivers/:id` | Online/offline is inferred from `last_event` |
| Payment profiles, runs, settlement | ✅ generate run, approve and close the period, mark items paid **with transaction reference**, adjustments, audit log | `GET /payment-profiles`, `/driver-earnings`, `/trips/:id/run-item` | Period status `paid` is never set; some data-layer errors are not checked |
| Payout disputes (payment queries) | ✅ resolve on `/driver-earnings` | `POST /driver-earnings/disputes` | Complete end to end |
| Early settlement | ❌ no approve/pay UI | `GET/POST /driver-earnings/settlements` | Table not live (501) |
| Support tickets | ❌ no support page at all | `/support/tickets[/:id[/messages]]` | Tables not live (501); office replies impossible |
| Bank / payout details | ❌ | ❌ | No table, API or UI anywhere |
| Notifications | Only `POST /trips/:id/assign` with `notifyDriver` (REST) and the generic `POST /notifications/trip` | | Web-console assignment sends **no** push |

**Conclusion:** the portal is the reference for trips, shifts, earnings and payout disputes. For documents, profile corrections, early settlement and support, it only has the *driver* side. These workflows cannot be completed from any admin UI today.

## 3. Mobile parity (after the earlier fixes)

| Feature | Android | iOS | Gap |
|---|---|---|---|
| Login / logout / invalid credentials / change password | ✅ | ✅ | — |
| **Forgot password** | ❌ | ❌ | Missing in both. The portal has a `/reset-password` page that can be reused. |
| Session-expiry message | ✅ | partial (silently returns to login) | iOS |
| Onboarding: signature, photo, licence, RC, vehicle | ✅ | ✅ | — |
| Documents: status, preview, upload, change request | ✅ | ✅ | — |
| Profile view and correction requests | ✅ (501 live) | ✅ (missing table live) | DB migration not applied |
| Trips: today/later/history, detail, round trips, run flow, signatures, mileage, feedback | ✅ | ✅ | — |
| **Pickup OTP** (`pick_up_otp` / `return_pick_up_otp`, which the portal generates on assignment) | ❌ | ❌ | Missing in both |
| No-show | ❌ | ❌ | No backend status for it (`tripStatus` has no no_show); out of scope |
| Open trips: claim / decline | ✅ | ✅ | — |
| Shift: pull-out/in, online/offline, breaks, history, date filters | ✅ | ✅ | — |
| Live location while online in the background | partial (foreground only) | ✅ | Android |
| Earnings: per trip, week/month/all-time, settlement status, early settlement, queries, transaction reference | ✅ | ✅ | — |
| Bank / payout details | ❌ | UI-only stub | No backend in any app |
| Support: tickets, categories, statuses, messages | ✅ (501 live) | ✅ (missing table live) | DB migration not applied, plus no office UI |
| Push registration and tap routing | ✅ (needs `google-services.json`) | ✅ (needs `GoogleService-Info.plist`) | Firebase app registration |
| In-app notification list | ❌ | ❌ | No backend (no notifications table) |
| Offline banner | ❌ | ❌ | UX gap in both |
| Light / dark theme | ✅ | ✅ | — |
| Backend path | Portal API | Direct Supabase (documents via portal) | Inconsistent authorization paths |

## 4. Backend / database

> **Update 2026-12-13.** Every migration in `supabase/migrations` is now applied to production, including the
> ones this table lists as not applied. That adds the support, profile-change and early-settlement tables,
> `driver_email_exists()`, payout methods (backend for "Bank / payout details"), the notifications inbox
> ("In-app notification list") and trip no-show (`trips.no_show_at`). See
> [02-database-schema.md](02-database-schema.md#migrations-applied-to-production-supabasemigrations). The rows
> below are kept as written on 2026-12-11.

| Item | State |
|---|---|
| `support_tickets`, `support_ticket_messages`, `profile_change_requests`, `early_settlement_requests`, `drivers.alternate_phone`, `pull_in_out_history.address`, `driver_email_exists()` | Migrations written in `backend/supabase/migrations`; **not applied** to production |
| `driver_documents`, `driver_vehicle_details`, bucket `driver-documents` | Live in production, but only in `urbanroutes-portal/scripts/…sql`, not in backend migrations or the 12-10 schema snapshot |
| Baseline migration | Missing, so there is no reproducible database. Now addressed for tests by `backend/tests/e2e` (local stack built from the schema dump) |
| Staging project | None. Vercel Preview uses the production env |
| Database tests (RLS, triggers) | None |
| Edge functions | Local refactors not deployed; `assign-trip-drriver` has no org-level authorization |

## 5. Security findings (new and carried over)

1. **`driver_documents` / `driver_vehicle_details` RLS:** the driver policy is `FOR ALL` on their own rows. A driver can call PostgREST directly with their JWT and set their own `review_status = 'verified'`, skipping review. Fix: drivers may only select; writes go through the portal, or a WITH CHECK that pins `review_status = 'submitted'`.
2. **Portal routes with no role checks** (carried over from the API audit):
   - `GET /trips` with another `driverId` or `unassigned=true`;
   - `POST /notifications/trip` can send a push to any user (`userId: 0` broadcasts);
   - `POST /storage/signatures` has no org path prefix;
   - org-wide `GET /passengers`, `/drivers`, `/vehicles`, `/funding-sources`.
3. **iOS calls `trips_notifications` with the anon key** as Bearer. The function trusts the body, which is the same issue as #2 but reachable by anyone holding the anon key.
4. **`create_user` and `assign-trip-drriver`** have no caller authorization (edge functions, service role).
5. **Firebase service-account key** was bundled in a deployed function. It needs rotating (from `docs/10`).

## 6. Testing state

| Repo | Unit | Integration / API | UI / E2E | CI |
|---|---|---|---|---|
| Backend | Deno handler tests (≈11), Python CI helper tests | none | none | `validate.yml` (main only) |
| Portal | none | `verify:api` script (static) | none | none |
| Android | ≈110 JVM tests | none | `androidTest` empty, no Compose test dependency | none |
| iOS | 68 Swift Testing | none | 18 XCUITest flows (mock data) | none |

## 7. Plan

Mobile, no decision needed:
- forgot password (both)
- pickup OTP check (both)
- iOS session-expiry message
- offline banner (both)
- Android background location while online
- iOS notifications through the portal instead of the anon-key edge function

Backend (local, not deployed):
- migration for the `driver_documents` table and the RLS fix
- e2e stack, seed data, pgTAP RLS tests
- CI jobs

Tests:
- Android Compose UI tests
- iOS settlement and shift-range unit tests
- portal Vitest and Playwright against the local stack
- mobile and portal CI workflows

Needs a decision:
- admin UI in the portal for document verification, profile-request approval, support office replies and early-settlement approval;
- a bank/payout details feature (new table and API; sensitive data);
- moving iOS fully onto the portal API, like Android.
