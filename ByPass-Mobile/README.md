# ByPass — mobile apps

**ByPass** (by Sanand) is one app for everyone: drivers of client organisations today, and the public ByPass
services (rides, certified drivers, parcels) as they roll out. The iOS and Android versions share the ByPass
Supabase project and the ByPass portal's `/api/v1` REST API, so users see the same data whichever app they use.

| Folder | Platform | Stack | Bundle / application ID |
|---|---|---|---|
| [`IOS/Caption`](IOS/Caption/README.md) | iOS 17+ | Swift 6, SwiftUI, XcodeGen | `com.sanand.bypass` |
| [`Andriod/Captain`](Andriod/Captain/README.MD) | Android 8.0+ (API 26) | Kotlin, Jetpack Compose | `com.sanand.bypass` |
| `Andriod/Ubtr` | Android | Separate app, not covered here | — |

Both apps are built feature for feature, with the same screens, wording, statuses and backend calls.
When you change one, make the same change in the other.

## Features

- **Sign-in and onboarding:** email and password sign-in, password reset, profile photo, signature (draw or upload, with retake), and documents with photo retake.
- **Home:**
  - map with the online / offline bar;
  - bottom sheet with today's trips;
  - shift strip (Pull out / Pull in / On break);
  - the To do, Done and Last pickup tiles open the matching trip.
- **Pull-out / pull-in:**
  - odometer, current time (kept up to date until the driver edits it) and GPS address;
  - Go online = pull-out, Go offline = pull-in (break). Several shifts a day are supported.
- **Trips:**
  - today's trips with filters, trip details, decline with a reason, and the full trip run (navigation, pickup, drop-off, passenger signature);
  - the Earned tile opens Earnings, and each trip's earnings figure opens that trip's earnings page.
- **Open trips:** claim trips other drivers declined.
- **Trip history and shift history:**
  - every trip opens its details;
  - shift history has date filters and shows breaks.
- **Earnings and settlement:**
  - weekly automatic settlement schedule;
  - per-trip earnings and settlement status, with the transaction ID once paid;
  - "Payment not received?" queries;
  - early settlement for selected trips or for the week so far.
- **Support tickets:**
  - categories (Payment, Report a passenger, Trip, Vehicle, Documents, App, Other);
  - a payment form and a passenger report with trip and passenger dropdowns;
  - a conversation thread, Mark as replied, Close, and a badge when the office replies.
- **Driver profile:**
  - contact details (including an alternate phone), blood group, licence and full vehicle details;
  - requests to update name, mobile, alternate phone, email or blood group. The office approves each one.
- **Other:** My Documents, Payment information (iOS), push notifications (FCM), and light / dark / system appearance.

## Backend

- Supabase project shared with `routeme/user` (Flutter) and `routeme/desktopadmin` (office console).
- Keys live only in git-ignored files:
  - iOS: `IOS/Caption/Config/Secrets.xcconfig`
  - Android: `Andriod/Captain/local.properties`
  - Never commit them.

**Database migrations the apps need.** They are in `routeme/desktopadmin/` and are applied by hand in the Supabase SQL editor; try them on a test database first.

| File | Needed for | Status |
|---|---|---|
| `database_migration_payment*.sql` (payment, security, driver_read, driver_earnings, mileage, autogenerate) | Earnings | Already in use |
| `database_migration_pull_location.sql`, `database_migration_pull_address.sql` | Location and address on pulls | Check if applied |
| `database_migration_payment_driver_settlement.sql` | Settlement schedule, early settlement requests | **Not applied yet** |
| `database_migration_driver_support.sql` | Support tickets, profile update requests, `drivers.alternate_phone` | **Not applied yet** |

Until a migration is applied, the apps degrade gracefully:
- Early settlement shows "isn't enabled".
- Support shows "isn't set up yet".
- The settlement schedule falls back to weekly on Monday.

**Still to build in the office console (`desktopadmin`):**
- reply to and close support tickets;
- approve or reject profile update requests (approving applies the change);
- review early settlement requests;
- answer payout queries.

## Design mode (sample data)

Both apps have a debug-only **mock mode** with sample trips, shifts, earnings, tickets and profile data. It
needs no account or network, which makes it useful for UI work, screenshots and UI tests. See each
platform's README for the launch flags.

## Push notifications (manual setup still needed)

- Create Firebase apps for `com.sanand.bypass` (iOS) and `com.sanand.bypass` (Android).
- Download the config files:
  - `GoogleService-Info.plist` → `IOS/Caption/Sources/App/`
  - `google-services.json` → `Andriod/Captain/app/`
- Upload an APNs key to Firebase and enable the Push capability for the iOS app.
- The FCM token is saved to `users."fcmToken"` and cleared when the driver signs out.
