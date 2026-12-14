# Urban Captain — iOS

Native SwiftUI driver app. It uses the same Supabase backend as the Flutter app (`routeme/user`) and the
Android app (`../../Andriod/Captain`). [`FEATURES.md`](FEATURES.md) maps every screen to its Flutter source.

- iOS 17+, Swift 6, SwiftUI with `@Observable` view models
- The Xcode project is **generated** by [XcodeGen](https://github.com/yonaskolb/XcodeGen) from `project.yml`
- Swift packages: `supabase-swift` 2.x, `firebase-ios-sdk` 11.x (Core and Messaging)
- Bundle ID `com.urbroute.captain.swift`, scheme `UrbanCaptain`

## Setup

```sh
brew install xcodegen
cd IOS/Caption
cp Config/Secrets.example.xcconfig Config/Secrets.xcconfig   # then fill in SUPABASE_URL and SUPABASE_ANON_KEY
xcodegen generate                                            # creates UrbanCaptain.xcodeproj
open UrbanCaptain.xcodeproj
```

- `Config/Secrets.xcconfig` is git-ignored. Use the same Supabase URL and anon key as the Flutter app.
- Driver documents (status, upload, preview, vehicle details, change requests) go through the portal REST API, like the Android app. Set `PORTAL_BASE_URL` (`https:/$()/www.urbroute.com`) and `PORTAL_API_KEY` (one value of the portal's Vercel env `PORTAL_REST_API_KEYS`) in `Config/Secrets.xcconfig`. Without them the documents screens say "not connected"; everything else still works.
- Run `xcodegen generate` again **after adding, moving or deleting a Swift file**, or the file won't be in the project.
- Signing is automatic with team `RHLPT88684` (see `project.yml`).
- For push notifications, add `Sources/App/GoogleService-Info.plist` (from Firebase). Without it the app runs and push is simply off.

## Build and run

From Xcode, choose the `UrbanCaptain` scheme and a simulator or a connected iPhone, then Run.

From the command line:

```sh
# Simulator
xcodebuild -project UrbanCaptain.xcodeproj -scheme UrbanCaptain \
  -destination 'platform=iOS Simulator,name=iPhone 17' build

# Device build, install and launch (the phone must be unlocked)
xcodebuild -project UrbanCaptain.xcodeproj -scheme UrbanCaptain \
  -destination 'generic/platform=iOS' -derivedDataPath build/dd -allowProvisioningUpdates build
xcrun devicectl device install app --device <UDID> build/dd/Build/Products/Debug-iphoneos/UrbanCaptain.app
xcrun devicectl device process launch --device <UDID> com.urbroute.captain.swift
```

`xcrun devicectl list devices` shows the UDID. A first install on a new iPhone needs Developer Mode turned
on, and the developer certificate trusted under Settings → General → VPN & Device Management.

## Tests

```sh
xcodebuild test -project UrbanCaptain.xcodeproj -scheme UrbanCaptain \
  -destination 'platform=iOS Simulator,name=iPhone 17'
```

- **Unit tests** (`Tests/UnitTests`, Swift Testing) cover:
  - the pay calculator and settlement rules;
  - shift sessions (several pulls a day, overnight shifts);
  - support tickets and profile update validation.
- **UI tests** (`Tests/UITests/AppFlowUITests.swift`) run every driver flow in mock mode, some in both light and dark. They cover:
  - home, trips, decline, open trips and the full trip run with a signature;
  - pull-out / pull-in, account screens, and earnings with settlement;
  - support tickets, profile update requests, the pull-in time, and the stat and earnings links.
- Use a dedicated simulator. Set its location first, or pull sheets wait on "Finding your location…":
  `xcrun simctl location <UDID> set 37.7825,-122.4100`

## Design mode (debug builds only)

Pass launch arguments (Scheme → Run → Arguments, or `app.launchArguments` in UI tests):

| Argument | Effect |
|---|---|
| `-mockData` | Sample data, no account or network (`Services/MockData.swift` and the `Mock*Backend` types) |
| `-skipSetup` | Skip the missing-documents setup screens |
| `-startTab trips\|account\|open` | Open a tab |
| `-tripsFilter upcoming\|completed` | Trips tab filter |
| `-panel collapsed\|expanded` | Home sheet height |
| `-openShiftHistory`, `-shiftRange …` | Open Shift history |
| `-openEarnings` | Open Earnings |
| `-openSupport` | Open Support tickets |
| `-openProfile` | Open Driver profile |
| `-openTrip <id>` | Open that trip's detail screen |
| `-openMyDocuments` | Open My Documents |
| `-openPull out\|in` | Open a pull sheet |
| `-appearance light\|dark\|system` | Force the theme |
| `-askPush` | Ask for notification permission in mock mode |

## Code map

```
Sources/
  App/            entry point, AppDelegate (push), Info.plist, assets, fonts
  Design/         Theme (Brand colours, AppFont, Spacing, Radius), shared components, motion, SignaturePad
  Models/         DBUser / DBDriver / DBVehicle, Trip, driver documents
  Services/       Supabase client, auth, trips, shifts, open trips, documents, push,
                  SupportService (tickets, profile requests), MockData
    Payments/     pay calculator, profiles, earnings backend, Settlement (schedule, early requests, queries)
  Features/
    Auth/         splash, login, RootView (wires every backend into MainTabView)
    Home/         MainTabView, HomeView (map), OnlineBar, TripsPanel (bottom sheet, shift strip)
    Shift/        PullSheet, ShiftViewModel (sessions, breaks), ShiftHistoryView
    Trips/        TripsView, TripDetailView, cards, decline sheet, earnings view model
    TripRun/      the active trip flow
    OpenTrips/    open trips list
    History/      trip history
    Earnings/     settlement view model, trip earnings detail, early settlement, how settlements work
    Support/      SupportView, TicketDetailView, NewTicketView, SupportViewModel
    Account/      AccountView, ProfileView, ProfileUpdateRequestView, EarningsView, payment info, password
    Documents/    document capture (with retake), My Documents, vehicle documents, change requests
    Onboarding/   signature setup
```

Conventions:
- Each feature reads its backend through a protocol (`ShiftBackend`, `SettlementBackend`, `SupportBackend`, …) with a `Live…` version (Supabase) and a `Mock…` version (design mode). `AuthService.<feature>Backend(for:)` picks one.
- Shared view models (trips, shift, earnings, settlements, support) are created in `MainTabView` and passed down with `.environment(...)`.
- Colours always come from `Brand` (they adapt to light and dark mode). Don't hard-code white or black text on `Brand.ink` backgrounds, because `ink` turns light in dark mode.
- If a backend table doesn't exist yet (migration not applied), the screen shows a "not set up" message instead of an error.

## Backend notes

- Pulls are upserted in `pull_in_out_history` on `unique_identifier`:
  - The first pull of each type in a day uses the Flutter key `<driverId>_<y>_<m>_<d>_out|in`.
  - Later pulls that day add `_HHmmss`.
- Support tickets, profile update requests and early settlement need the migrations listed in the
  [root README](../../README.md#backend).
