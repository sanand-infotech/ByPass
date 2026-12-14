# iOS to-do: catch up with the Android app

> **Status 2026-12-14: items 1-7 are implemented on iOS** (same branch). Simulator build ok; 38/38 new unit tests
> pass (`Tests/UnitTests/AndroidParityTests.swift`). Not yet tested end to end against production: password
> reset email, no-show, deletion ticket, Apple/Google sign-in. 7f: the payout-details entry is hidden (no portal
> payout-methods endpoint is live yet). The Sign in with Apple entitlement is in `project.yml` and
> the App ID capability is enabled (2026-12-14); set APPLE_SIGN_IN_ENABLED = YES once Supabase's Apple provider is on. The trip run still writes to Supabase directly (larger gap, section 4).

Updated 2026-12-13 (store-review items added). The Android driver app (`Andriod/Captain`, branch `feature/mediroutes-inspired-features`)
gained the features below. The portal and database they rely on are live in production (portal PR #8;
database migrations up to `20261213000600`). The iOS app has none of them yet.

Each item says what Android does, which API it uses, where iOS is today, and what to build. The Android files
are the reference; port the behaviour, not the Kotlin.

All portal calls go to `PORTAL_BASE_URL` + `/api/v1/...` with the `x-api-key` header and, unless noted, the
driver's Supabase access token as `Authorization: Bearer <token>`. Responses are
`{ "ok": true, "data": ... }` or `{ "ok": false, "error": { "message", "code" } }`. iOS already has this
client: `Sources/Services/PortalAPIClient.swift`.

## Summary

| # | Item | Android | iOS today | Priority |
|---|---|---|---|---|
| 1 | Forgot password with an emailed code | done | missing | high |
| 2 | Passenger no-show at pickup | done | missing | high |
| 3 | Pickup time = `trip_time_only`, "Will call", return times | done | shows the appointment time as pickup | high |
| 4 | Open trips: decline and accept through the portal | done | writes Supabase directly and sends its own alerts | high |
| 5 | Vehicle paperwork shows which vehicle it belongs to | done | missing | medium |
| 6 | Unit tests for the rules above | done | missing | medium |
| 7 | App Store review items: Sign in with Apple / Google, account deletion, demo, privacy and support links, report button, no "coming soon" | done (not yet built) | missing | high, before submission |

## 1. Forgot password (email, then code, then new password)

**Android:** `ui/auth/PasswordResetScreen.kt`, `data/PasswordReset.kt`, `data/AuthRepository.kt`
(`sendPasswordResetCode`, `verifyPasswordResetCode`, `setNewPassword`, `abandonPasswordReset`), and the
"Forgot password?" link in `ui/auth/AuthScreens.kt`.

**Flow:**
1. The login screen shows a "Forgot password?" link that opens the reset screen.
2. **Email step.** Call `POST /api/v1/drivers/password-reset` with `{ "email": "<trimmed, lowercased>" }`.
   This call needs **only the API key, no sign-in**. The portal checks that the email belongs to an active
   driver, and only then does Supabase send the code. The answers:

   | Status | `error.code` | Show |
   |---|---|---|
   | 200 | `{ "sent": true }` | go to the code step |
   | 404 | `no_account` | "There's no driver account for this email. Check the address, or ask your dispatcher." |
   | 429 | `rate_limited` | "A code was sent a moment ago. Wait a minute, then try again." |
   | 400 | `invalid_payload` | "Enter a valid email address." |
   | other / no network | | "We couldn't send the code right now. Please try again." / "No internet connection. Please try again." |

3. **Code step.** Accept digits only (strip spaces so a pasted "123 456" works), 6 to 10 digits. Verify with
   Supabase Auth: `verifyOTP(email:token:type: .recovery)`. That signs the user in with a recovery session.
   Show "Send a new code" after a **60-second** countdown, and "Use a different email".
   Wrong or expired code: "That code isn't right or has expired. Check the latest email, or send a new code."
4. **Password step.** New password plus confirmation, **6 to 30 characters**, and they must match. Save with
   `update(user: UserAttributes(password:))`, then **sign out**, so the driver signs in again with the new
   password. "Same password" error: "Choose a password that's different from your current one."
5. **Done step.** Say the password changed, with a "Go to sign in" button.
6. If the driver leaves after the code was accepted but before saving, sign out the recovery session.

Do not call `resetPasswordForEmail` directly from the app: Supabase answers "success" even for unknown emails,
which is exactly what this flow fixes. The portal endpoint calls it after the account check.

**iOS today:** `Sources/Features/Auth/LoginView.swift` has no reset link and there is no reset screen.

**Test:** a known driver email gets one email with a 6-digit code; an unknown email gets the "no driver
account" message and no email; a second request within a minute gets the "wait a minute" message.

## 2. Passenger no-show

**Android:** `ui/run/TripRunScreen.kt` (button and dialog), `ui/run/TripRunModel.kt` (`markNoShow`,
`canMarkNoShow`, outcome `NoShow`), `data/api/NoShowResult.kt`, `PortalApiFunctions.markNoShow`.

**Flow:**
1. At the **pickup step only** (the driver has arrived, the passenger is not on board, the trip is not
   finished), show "Passenger didn't show up".
2. A confirm dialog with an optional note (up to 500 characters).
3. Call `POST /api/v1/trips/{id}/no-show` with `{ "note": "..." }`, leaving `note` out when it's empty. The portal
   cancels the trip, sets `trips.no_show_at`, writes the trip history and applies the org's rule for the
   return leg.
   The answer is `{ tripId, tripStatus, noShow, returnCancelled }`.
4. On success: stop location recording, end the run, set driver events to `"No Show- <passenger name>"` /
   `"No upcoming trips"`, and show the outcome. If `returnCancelled` is true, say the return trip was
   cancelled too.
5. Errors:

   | Status | Show |
   |---|---|
   | 409 (`invalid_state`) | "This trip is already cancelled or completed, so it can't be marked as a no-show." |
   | 403 | "This trip is no longer assigned to you." |
   | 404 | "This trip could not be found. It may have been removed by dispatch." |
   | other | "Could not mark the no-show. Check your connection and try again." |

**iOS today:** no-show exists only as a support ticket category (`SupportService.swift`), not in the trip run.

## 3. Trip times as the portal shows them

**Android:** `data/model/Trip.kt` (`pickupTimeText`, `appointmentTimeText`, `returnPickupTimeText`,
`returnAppointmentTimeText`, `isWillCall`, `clockOrWillCall`), `ui/trips/TripDetailScreen.kt`.

**Rules:**
- The pickup time is `trip_time_only`, and the appointment time is `appointment_time_only`. They are
  different things, as on the portal.
- A leg with no valid `HH:mm` pickup time shows **"Will call"**: dispatch sets the time when the passenger
  calls.
- Trip details list:
  - pickup;
  - appointment, when set;
  - for round trips only, the return pickup (`return_trip_time_only`, shown always, "Will call" when empty)
    and the return appointment (`return_appointment_time_only`), when set.

**iOS today:** `Sources/Models/Trip.swift` `pickupTimeText` returns `appointmentTimeOnly ?? tripTimeOnly`, so
it shows the **appointment** time as the pickup. This is used on Home, Trips, Open trips, Earnings and Trip
details. Fix it there once, then add the other three time texts to `TripDetailView.swift`.

## 4. Open trips: decline and accept through the portal

**Android:** `data/OpenTripsRepository.kt`, `PortalApiFunctions.declineTrip` / `claimTrip`.

**What changed:** decline and accept no longer send any notification from the app. The portal sends them
itself and also writes the trip history. It now **refuses** driver-sent alerts to anyone but the passenger of
the driver's own trip, and on accept the passenger had been getting the same alert twice.
- Decline: `POST /api/v1/trips/{id}/cancel` with `{ "reason": "...", "releaseToPool": true }`.
- Open trips list: `GET /api/v1/declined-trips`.
- Accept: `POST /api/v1/trips/{id}/claim` with `{}`. 409 means another driver took it first.

**iOS today:** `Sources/Services/OpenTripsService.swift`:
- `decline` updates `trips` and inserts into `trips_cancelled_by_users` directly in Supabase.
- `accept` updates `trips_cancelled_by_users` and `trips` directly in Supabase.
- Both send their own notifications (to the passenger, plus broadcasts to `userId: 0`) through the
  `trips_notifications` edge function.

So an iOS decline or accept leaves no trip history in the portal, and its alerts follow different rules from
Android's.

**To do:**
1. Switch `decline` and `accept` to the two portal endpoints.
2. Delete the app-side `notify(...)` calls in `OpenTripsService`.
3. Keep `TripRunModel`'s passenger status updates ("driver on the way" and so on). Those are allowed. Send
   the passenger's **user** id (`users.id`), not `passengers.id`.

Related, larger gap (not part of this Android release): iOS still writes the trip run (`TripRunService.swift`:
`trips`, `trip_routes`, `drivers` events, feedback) straight to Supabase. Android sends these through
the portal:
- `PATCH /api/v1/trips/{id}`: status, times, mileage, comments, signatures, feedback.
- `/api/v1/track-record/{tripId}`: route points.
- `/api/v1/drivers/{id}`: driver events.

Moving iOS to the same endpoints gives both apps one set of rules and one history.

## 5. Vehicle paperwork belongs to the vehicle

**Android:** `data/VehiclePaperworkContext.kt`, `ui/account/VehicleDocumentsScreen.kt`, and
`DocumentsRepository` (reads `vehicle_id` and `driver_id` of the vehicle-details row).

**Background:** since migration `20261213000300`, `driver_vehicle_details` and the `vehicle_registration`
document carry `vehicle_id`. `driver_id` is now the driver who **provided** the paperwork, who may be an
earlier driver of the same vehicle.

**Screen rules:**
- At the top of the vehicle paperwork screen, show which vehicle it's for: the vehicle's name, else
  "year make model", then " · plate"; fall back to "Vehicle #id". Use the paperwork's `vehicle_id` if it
  matches an assigned vehicle, else the first assigned vehicle.
- No vehicle assigned: say so (the driver can still fill it in; dispatch links it later).
- Paperwork on file whose `driver_id` is not the signed-in driver: note that an earlier driver of this vehicle
  provided it.

**iOS today:** `Sources/Features/Documents/VehicleDocumentsView.swift` shows the details without saying which
vehicle they belong to. The API is the same one Android uses (`PortalDocumentsAPI.swift`); read the two extra
fields.

## 6. Tests

Android added JVM unit tests for these rules:
- `auth/PasswordResetTest.kt`
- `api/NoShowTest.kt`
- `trips/TripTimesTest.kt`
- `documents/VehiclePaperworkContextTest.kt`

Port the same cases to `Tests/` (XCTest). Keep the pure rules (code cleaning, password checks, error
messages, will-call, vehicle label) out of the views, so they can be tested without a simulator.

## 7. App Store review items

Android added these on 2026-12-13. They are in code on `feature/mediroutes-inspired-features` but **not yet
built or tested**. Port the behaviour; Apple's rules differ in places, as noted.

### 7a. Sign in with Apple and Google

**Android:** `data/SocialSignIn.kt` (nonce, messages), `data/GoogleSignIn.kt` (Credential Manager),
`AuthRepository.signInWithGoogle` / `signInWithApple` / `completeBrowserSignIn`, buttons in `ui/auth/AuthScreens.kt`.
Each button only shows when it's configured (`auth.googleWebClientId`, `auth.appleEnabled`).

**How it works:**
- Google: get a Google ID token with a nonce (the SHA-256 hex of a random value goes to Google, the raw value
  to Supabase), then `signInWithIdToken(provider: .google, idToken:, nonce:)`.
- Apple: on Android it opens the browser (Supabase OAuth, PKCE) and returns via
  `bypass://login-callback`. **On iOS use native Sign in with Apple** (`ASAuthorizationAppleIDProvider`
  with a hashed nonce, then `signInWithIdToken(provider: .apple, ...)`). No browser is needed.
- Driver accounts are created by the office. Supabase links a Google or Apple identity to the existing driver
  when the verified email matches. If `GET /api/v1/me` then answers 403 `user_inactive`, sign straight back
  out and show "This Google/Apple account isn't linked to a driver. Sign in with the email your office
  registered, or ask your dispatcher to add it."
- Apple "Hide my email" gives a relay address that won't match the driver's email, so that driver gets the
  message above. Explain this on the button's hint text.
- Show the buttons under "or", below the email sign-in. Closing the sheet shows no error.

**App Store rule (4.8):** if the iOS app offers Google sign-in, it must also offer Sign in with Apple. Apps
that only use accounts created by the business are exempt. Either ship both or neither on iOS.

**Setup:**
- Google OAuth client ids are free. Enable the Google provider in Supabase.
- Sign in with Apple needs the Apple Developer account the app is already published under. Enable the
  Apple provider in Supabase with the bundle id.

### 7b. Account deletion

**Android:** `data/AccountDeletion.kt`, `ui/account/DeleteAccountSheet.kt`, the "Delete account" row in Account >
Privacy.

**What it does:**
- Driver accounts belong to the office, so the app sends a deletion **request** as a support ticket:
  `POST /api/v1/support/tickets` with:

  ```json
  { "category": "other", "subject": "Delete my account",
    "description": "Please delete my driver account and the personal data linked to it.\nName: …\nEmail: …\nReason: …",
    "details": { "request": "account_deletion" } }
  ```

  The office sees it on the portal's Support tickets page.
- Before sending, the screen explains what is deleted and what is kept (records the law requires), takes an
  optional reason (up to 1000 characters), and asks for an "I understand" tick.
- When an open request exists (newest active ticket with `details.request = account_deletion`), show its status
  and an "Open the request" button instead of a second form.
- If support isn't available, offer to email the support address (`links.supportEmail`) instead.
- Ticket details show "Request: Delete my account".

**App Store rule (5.1.1(v)):** the app must let the user start deletion in the app. A request the business then
processes is accepted when the account is managed by a business; say so in App Review notes.

### 7c. Demo for reviewers

**Android:** "Explore the demo (sample data)" on the sign-in screen (`app.demoEnabled`, on by default):
- It runs the existing sample-data mode in release builds: `DebugFlags.startDemo()`,
  `AuthRepository.startDemo()`. Nothing is sent.
- Account shows a demo banner, and Sign out becomes "Exit demo".
- Delete account and Report also work in the demo, against the sample support inbox.

**iOS:** iOS already has the `mockData` launch argument. Expose it the same way from `LoginView`, and keep
real-data and sample state apart (Android keys its per-session state by "sample" or "live" plus the user id,
because the sample driver's id 1 can match a real account). For App Review, either describe the demo button
or give a real test driver account in App Store Connect.

### 7d. Privacy and support

**Android:**
- The sign-in screen footer has "Privacy policy · Terms · Help".
- Account has:
  - Support: Report a problem, Email support (if configured), Help website.
  - Privacy: Privacy policy, Terms of service, Delete account.
- The URLs come from config (`links.privacyUrl`, `links.termsUrl`, `links.supportEmail`).

**Blocker for both stores:** `https://YOUR-BYPASS-PORTAL-HOST/privacy` and `/terms` are placeholders on the portal ("not
published here yet"). Publish the real policy and terms before submitting either app. Also fill in the
privacy "nutrition label" in App Store Connect.

### 7e. Report button

**Android:**
- Trip details already had "Report a problem with this trip".
- New: a flag button in the active trip screen's top bar. It opens the new-ticket sheet with the trip
  attached, and the driver stays on the trip afterwards.
- New: "Report a problem" in Account > Support.

**iOS:** add the same two entry points (`TripRunView`, `AccountView`) using the existing `NewTicketView`.

### 7f. No "coming soon"

Android has no "coming soon" or unfinished screens. Check iOS for any (for example the payout-details screen,
which was a UI-only stub in the 2026-12-11 gap analysis: it now has a backend, `driver_payout_methods`, so wire
it up or remove it before submission).

## Not needed on iOS

- No new configuration: same `PORTAL_BASE_URL` and `PORTAL_API_KEY`.
- The recovery email is the same one the portal and Android use (it contains the code). If it ever shows a
  link instead, change the Supabase recovery template to use `{{ .Token }}`.
- The database changes are already live.
