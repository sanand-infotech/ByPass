# Urban Captain — Android

Native Jetpack Compose driver app. It uses the same Supabase backend as the Flutter app (`routeme/user`) and
the iOS app (`../../IOS/Caption`). Screens, wording and statuses match iOS; when in doubt, the iOS source is
the reference.

- Kotlin 2.5, Jetpack Compose (Material 3), Java 17
- minSdk 26 (Android 8.0), targetSdk 37
- supabase-kt 3.9 (auth, postgrest, storage, functions), Firebase BoM 35.2 (Messaging)
- Application ID `com.urbroute.captain`

## Setup

1. Open `Andriod/Captain` in Android Studio, or use the Gradle wrapper. You need JDK 17.
2. Copy `env.properties.example` to `env.properties` (git-ignored) and fill in the Portal API and Supabase Auth values (`local.properties` can also override any of these):
   ```properties
   portal.baseUrl=https://www.urbroute.com
   portal.apiKey=YOUR_PORTAL_REST_API_KEY
   portal.apiPrefix=/api/v1
   supabase.url=https://YOUR-PROJECT-REF.supabase.co
   supabase.anonKey=YOUR_ANON_KEY
   ```
   They reach the code as `BuildConfig.PORTAL_BASE_URL`, `BuildConfig.PORTAL_API_KEY`, `BuildConfig.PORTAL_API_PREFIX`, `BuildConfig.SUPABASE_URL`, and `BuildConfig.SUPABASE_ANON_KEY`. All API paths are centralized in `data/api/ApiEndpoints.kt` and `data/api/PortalApiFunctions.kt`.
3. For push notifications, add `app/google-services.json` (from Firebase). The Google services plugin is only applied when that file exists, so the app builds without it and push is simply off.

## Build, install, run

```sh
./gradlew :app:assembleDebug                      # app/build/outputs/apk/debug/app-debug.apk
./gradlew :app:installDebug                       # onto the connected device or emulator
adb shell am start -n com.urbroute.captain/.MainActivity
```

For a release build: `./gradlew :app:assembleRelease`. Configure your signing key first.

## Tests

```sh
./gradlew :app:testDebugUnitTest
```

JVM unit tests (`app/src/test/...`):
- `payments/`: pay calculator, settlement schedule and statuses, week-to-date, early requests, queries
- `shift/`: shift sessions, breaks, overnight shifts
- `support/`: profile update validation, ticket / message / request JSON parsing, the ticket workflow

UI flows are checked by hand on an emulator in mock mode; there is no automated UI suite yet. Compose test
tags are set on the key controls (`ticket-send`, `profile-request-send`, `pull-save`, `stat-todo`, …),
matching the iOS accessibility identifiers.

## Design mode (debug builds only)

Launch with intent extras for sample data and shortcuts:

```sh
adb shell am force-stop com.urbroute.captain
adb shell am start -n com.urbroute.captain/.MainActivity \
  --ez mockData true --ez skipSetup true --es startTab account --ez openSupport true
```

| Extra | Effect |
|---|---|
| `--ez mockData true` | Sample data, no account or network (`data/mock/MockData.kt` and the `Mock*` backends) |
| `--ez skipSetup true` | Skip the missing-documents setup screens |
| `--ez mockEmpty true` / `--ez mockAllDone true` | Empty day / all trips done |
| `--es startTab trips\|account\|open` | Open a tab |
| `--es tripsFilter …` / `--es panel collapsed\|expanded` | Trips filter / Home sheet height |
| `--es openPull out\|in` | Open a pull sheet |
| `--es runTrip <id>` | Start the trip run for a trip |
| `--ez openShiftHistory true` (`--es shiftRange …`, `--ez shiftPicker true`) | Shift history |
| `--ez openEarnings true` | Earnings |
| `--ez openSupport true` | Support tickets |
| `--ez openProfile true` | Driver profile |
| `--es openTrip <id>` | That trip's detail screen |

The theme follows the app's **Appearance** setting (Account → Settings). When it is set to Light or Dark, it
overrides `adb shell cmd uimode night yes|no`.

## Code map

```
app/src/main/java/com/urbroute/captain/
  CaptainApp.kt, MainActivity.kt   app start, notification channel, intent handling
  core/        AppConfig, DebugFlags (design-mode extras)
  data/        Supabase client, AuthRepository, TripRepository, ShiftRepository, OpenTripsRepository,
               DocumentsRepository, TripEarningsRepository, DriverStatusService, BackendDate
    model/     DbUser / driver / vehicle, Trip
    payments/  pay calculator, Settlement (schedule, early requests, queries), SettlementBackend
    support/   Support (tickets, profile requests, validation), SupportBackend (Live + Mock)
    mock/      sample data
  location/    trip location service, route recorder
  push/        FCM service, token saving, notification routing
  ui/
    RootScreen.kt   sign-in gate
    main/      MainGraph (tabs, routes, provides the shared view models)
    nav/       Navigator (routes, openEarnings / openSupport / openTicket / …)
    state/     view models + CompositionLocals (trips, shift, earnings, settlements, support)
    theme/     Brand colours, AppFont, Spacing, Radius (light and dark)
    components/ shared UI
    home/      map, online bar, TripsPanel (bottom sheet, shift strip, stat tiles)
    shift/     PullSheet, shift history
    trips/     trips list, trip detail, cards, decline
    run/       the active trip flow
    opentrips/ open trips
    earnings/  Earnings, trip earnings detail, early settlement, how settlements work
    support/   Support list, ticket detail, new ticket sheet
    account/   Account, Driver profile, profile update request, history, documents, password
    auth/      login, password reset, onboarding steps
```

Conventions:
- Every feature backend is an interface with a Live (supabase-kt) and a Mock version. `forUser(...)` picks one based on `DebugFlags.mockData`.
- Shared view models are created in `MainGraph` and provided through CompositionLocals (`LocalSettlements`, `LocalSupport`, …).
- Use `Brand` colours only, so screens work in light and dark mode.
- If a backend table doesn't exist yet (migration not applied), the screen shows a "not set up" message instead of an error.

## Backend notes

Same tables and rules as iOS. Support tickets, profile update requests and early settlement need the
migrations listed in the [root README](../../README.md#backend).
