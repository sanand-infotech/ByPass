# Urban Captain (Swift) — Feature and API Inventory

Source of truth: `routeme/user` (Flutter). Same Supabase project, tables, RPCs and
endpoints. Images and logos are copied from `routeme/user/assets`.

## Screens (Flutter → Swift target)

| Flutter screen | Purpose | Status |
|---|---|---|
| onboarding/onboarding.dart | Intro + sign-in/sign-up entry | Phase 4 |
| auth/login/login.dart | Email/password sign-in | **Done** (Phase 1) |
| auth/signup/sign_up.dart | Create account | Phase 4 |
| auth/reset-password/reset_password.dart | OTP reset (email must be a driver) | Phase 4 |
| auth/checkpoint/checkpoint.dart | Load user, driver gate, FCM token | Partial (Phase 1 gate) |
| auth/main/bottom_navigation.dart | Tab shell | Phase 2 |
| auth/main/rides_page/rides_page.dart | Today's trips | Phase 2 |
| auth/main/rides_page/trip_details.dart | Trip detail | Phase 2 |
| auth/main/rides_page/trip_page.dart | Active trip, live location | Phase 3 |
| auth/main/rides_page/signature_page.dart | Passenger signature | Phase 3 |
| auth/main/rides_page/cancel_ride_page.dart | Cancel with reason | Phase 2 |
| auth/main/rides_page/preview_comopleted_route.dart | Completed route preview | Phase 3 |
| auth/main/summary/summary_page.dart | Day summary | Phase 3 |
| auth/main/summary/perform_pull_inout_sheet.dart | Pull-out / pull-in with odometer | Phase 3 |
| auth/main/journeys/journey_page.dart + journey_card.dart | Journey history | Phase 2 |
| auth/main/open_trips/open_trips_page.dart | Browse open trips | Phase 2 |
| auth/main/open_trips/view_route.dart | Route for an open trip | Phase 2 |
| auth/main/earnings/trip_earnings_page.dart | Earnings | Phase 4 |
| auth/main/earnings/report_payout_sheet.dart | Report payout issue | Phase 4 |
| auth/main/payments/my_payment_profile_page.dart | Payment profile | Phase 4 |
| auth/main/messages/messages_page.dart + chat_page.dart | Dispatch messages | Phase 4 |
| auth/main/notifications/notifications.dart | Notifications list | Phase 4 |
| auth/main/feedback/add_feedback.dart | Feedback to team | Phase 4 |
| auth/main/account/account_page.dart | Profile, sign out | Phase 1 (sign out) / Phase 4 |
| auth/main/driver_signature_page.dart | Driver's own signature (first login) | Phase 1 gate → Phase 3 |
| unknown.dart | Blocked-account screens | **Done** (Phase 1) |

## Supabase data (same tables, same queries)

| Table | Operations in Flutter | Used by |
|---|---|---|
| users | select `*, drivers(*, vehicles(*)), org(*, funding_sources(*))` by `uuid` | login gate |
| drivers | select, update (status / break / location fields), eq `id` | profile, home |
| trips | select (today / open / by driver), upsert, update (status, signatures, mileage) | trips, trip page |
| trip_routes | select | route view |
| trips_cancelled_by_users | select, insert, update | cancel flow |
| pull_in_out_history | upsert | pull-out / pull-in |
| payment_profiles | select `*` | payments, earnings |
| payment_run_items | select | earnings |
| trip_payout_disputes | insert | payout report |
| signatures (storage bucket) | upload | trip signatures |
| rpc `driver_email_exists` | call | reset password (needs migration deployed) |

## External services

| Service | Endpoint / key | Used for |
|---|---|---|
| Supabase | SB_APP_URL / SB_ANNON_KEY | everything above |
| Edge function `create_login_entry` | POST `…/functions/v1/create_login_entry` | login history |
| Notifications | NOTIFICATION_URL | push send |
| Firebase Messaging | GoogleService-Info.plist | push tokens, incoming pushes |
| OSRM | `router.project-osrm.org/route/v1/driving/` | road route, distance, ETA |
| Stadia Maps | STADIA_MAPS_API_KEY | map tiles |
| OpenStreetMap | `tile.openstreetmap.org` | fallback tiles |
| Maps apps | maps_launcher | turn-by-turn navigation handoff |
| Location | CoreLocation | live driver position, background mode |

Keys live in `routeme/user/api-keys.json`; the Swift app reads them from
`Config/Secrets.xcconfig` (git-ignored). Never commit them.

## Phased plan

1. **Phase 1 — Foundation (done):** project, config, Supabase client, login, driver gate, blocked screens.
2. **Phase 2 — Trips core:** new design system; tab shell; today's trips; trip detail; open trips; journeys; cancel flow.
3. **Phase 3 — Live driving:** location tracking, OSRM route, navigation handoff, trip status changes, signatures (storage), pull-out/pull-in, day summary.
4. **Phase 4 — Account and money:** sign-up, reset password, earnings, payouts, payment profile, messages, notifications, feedback, account.
5. **Phase 5 — Release:** push notifications end to end, offline handling, performance pass, App Store assets.

## Blockers

- The test driver account signs in but has no matching `users` row for its auth UID. Fix the data before testing Phases 2–4 on a real driver.

## Whole-repo scan (`routeme/`)

The monorepo has three Flutter apps. Only **`user/` (Urban Captain, driver)** is being ported.
The other two are context, since they read or write the same data:

| App | Role | Relation to the driver app |
|---|---|---|
| `desktopadmin/` | Dispatch console (web/desktop) | Assigns trips and reads driver breadcrumbs (Track Record) |
| `rider/` | Passenger app | Creates trips; shows the driver's OTP and status |

### Backend functions (`edge_functions/supabase/functions`)

| Function | Called by | Notes for the Swift port |
|---|---|---|
| `create_login_entry` | driver app (`home_controler.dart:343`) | Writes `login_history`. **The URL is hard-coded to project `nvqmvahzoqktvjxpmasd`, but `api-keys.json` points to `mnwsrhrzakuklllphvzv`.** Confirm which project is live before porting. |
| `trips_notifications` | server-side (trip changes) | Sends FCM to `users.fcmToken`. The driver app needs FCM token save and receive. |
| `create_user` | admin console | Not used by the driver app. |
| `get_location_from_address` | passenger app (commented out) | Not used by the driver app. |
| `send_sms` | not called from client code | Not used by the driver app. |

### Pickup OTP (driver app)

- `trips.pick_up_otp` and `trips.return_pick_up_otp` hold the code.
- The driver app compares the rider's entered code with that value on the device (`trip_page.dart`, "Validate OTP" sheet). The Swift app should do the same, using the same columns.

### Track Record data contract (must stay identical)

- `drivers.last_location` ("lat,lon"), `on_break`, `speed`: written every 10 s or 5 m while Driving.
- `trip_routes(trip_id, lat_lon, created_at)`: breadcrumbs while a trip is open. **Never delete rows.**
- `pull_in_out_history`: shift start and end, with odometer.
- `trips.actual_time`, `mileage`, `signature_timestamp`: event times.

### Planned (not yet built anywhere)

- `driver_locations`: whole-shift location trace, from pull-out to pull-in, regardless of the open trip screen (`docs/TRACK_RECORD_SPEC.md`). Phase 3 in Swift should write this table, and the admin console can then read it.
- Index on `trip_routes(trip_id, created_at)`.

### Updated blockers

1. Test driver account has no matching `users` row for its auth UID.
2. `create_login_entry` project URL differs from `api-keys.json`. Decide which Supabase project is live.
