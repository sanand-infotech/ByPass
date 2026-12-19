# ByPass mobility plan: pilots, passengers, rides and parcels

**Status:** approved to start on 18 Dec 2026. Day 1 in progress.
**Date:** 18 Dec 2026 (updated the same day).
**Scope:**
- **Root console** (`ByPass/`): every new Super Admin feature.
- **Web portal** (`ByPass-Portal/`): new APIs and server logic only. Its look stays as it is.
- **Android and iOS:** a full redesign plus the pilot and passenger modes.
- **Backend:** additive database changes.

## How we branch

- `bypass` is the working branch. It was created from `main` on 18 Dec 2026.
- Every piece of work goes on a feature branch made from `bypass` (for example `feature/day-01`), and merges back into `bypass` through a pull request.
- `bypass` merges into `main` only when a milestone is signed off.
- Nothing is pushed straight to `main` or `bypass`.

## Summary

One ByPass login serves three account types: organization, pilot (driver) and passenger.

- **Pilots** publish scheduled trips (ride sharing) and take Quick Rides and parcel deliveries.
- **Passengers** book seats, request rides and parcels, and track them.
- **Super Admin** stays in the root console, which gets all the new admin features.
- **The mobile apps are redesigned** with one look for every role. The web portal and the root console keep their current look.

All of this is a **new, separate module** next to the organization product, which stays exactly as it is.

This is planned as a 15-working-day MVP. The decisions below were settled on day 1. The external accounts (payments, Firebase, legal) also start on day 1.

## Decisions

Status as of 18 Dec 2026:
- **Decided by Sanand:** 1, 2, 3, 9 and 10.
- **Going ahead with the recommendation:** 4 to 8, unless Sanand changes them.

1. **Payments: cash and UPI QR for the MVP; Razorpay later.** *Decided by Sanand.*
   - At drop-off the pilot's Collect screen shows a UPI QR (a sample QR for now) and the fare.
   - When the passenger has scanned and paid, or paid cash, the pilot taps Collect and the trip is marked paid.
   - Razorpay (UPI, cards, wallets) is on hold and comes after the MVP. PayPal no longer processes domestic INR payments inside India (since 2021).
2. **Super Admin: in the root console** (`ByPass/`, deployed as `bypass-console`). *Decided by Sanand.*
   - All new admin features go there: pilot verification, fare rules, live rides, refunds and disputes, mobility users.
   - The console already calls the portal's platform API (`/api/v1/platform/*`). The new admin APIs are added there as `/api/v1/platform/mobility/*`.
   - The organization portal gets no admin pages.
3. **Sign-in: Google on Android; Apple and Google on iOS, for pilots and passengers.** *Decided by Sanand.*
   - Public sign-up is Pilot and Passenger only. Android uses Google only. iOS offers Sign in with Apple and Google. There is no password and no SMS code.
   - After the first sign-in the app asks for a mobile number, city and emergency contact.
   - Organizations are still created from the backend, as today. Org drivers keep the email and password their office gives them, and can also use Google (or Apple on iOS) with that same email.
   - An org user sees "Organization" in the role switcher only if their office created them.
4. **Pilots are verified before going live.**
   - Pilots upload licence, vehicle RC, insurance and a photo, and Super Admin approves them.
5. **One ByPass app (`com.sanand.bypass`) with a role switcher**, not a separate passenger app.
6. **Database additions only, each with approval:**
   - enable PostGIS;
   - add a `mobility` schema;
   - add `public.account_roles`.
   - No existing table is altered or dropped.
7. **Launch:** bike, auto and car, in one city.
8. **Start on day 1:**
   - Firebase (Android) and an APNs key (iOS), needed for Quick Ride push;
   - legal review: the MoRTH Motor Vehicle Aggregator Guidelines and state rules apply to public rides.
9. **In-app chat between driver or pilot and passenger is part of the MVP.** *Decided by Sanand.*
   - It's on every trip: org trips, quick rides, parcels (pilot with sender and receiver) and shared trips (group chat).
   - Chats are stored with the trip and visible to support. Phone numbers are never shown.
10. **The mobile apps are redesigned; the web is not.** *Decided by Sanand.*
    - Android first, then iOS, with one look for org drivers, pilots and passengers.
    - The style is inspired by apple.com: white and light grey, near-black text, one blue for actions, yellow only for the live trip. It uses the Inter font, pill buttons, frosted bars over the map, and automatic dark mode.
    - Design canvas: https://claude.ai/artifact/9RQKFx8FbiSCPo7xYZiHqN
    - The portal and the root console keep their current look.

## What exists today (audit)

This comes from a read-only review of:
- ByPass-Portal;
- the root console (`ByPass/`);
- ByPass-Backend: 26 migrations and 8 edge functions;
- the Android and iOS apps;
- the live ByPass database: 44 tables, currently 1 org, 1 user, and no drivers, passengers or trips.

| Area | Today | Reuse |
|---|---|---|
| Login | Supabase Auth: email/password, forgot password, MFA. Google sign-in is wired in the app (off until configured) | One login for every role. Pilots and passengers sign up with Google (Android) or Apple/Google (iOS) |
| Profiles | `users`: one row per login (`uuid` unique), one `user_type`, one `org_id` | Keep as the shared profile. Roles move to `account_roles` |
| Organizations | Staff, drivers, passengers, trips and billing, isolated per org by RLS (`rls_is_org_staff` and similar) | Unchanged |
| Super Admin | `platform_admins` + root console + platform API (MFA required). Only sanand.infotech@gmail.com today | Same table, API and console; new mobility admin pages are added to the console |
| Maps | Ola Maps server-side (directions, distance matrix, autocomplete, geocoding), Stadia tiles; osmdroid (Android), MapKit (iOS) | Traffic-aware ETA, fares and matching |
| OTP / tracking | `trips.pick_up_otp`, `trip_tracking_links`, driver location history | Same ideas, rebuilt without org scoping |
| Push / SMS / email | `trips_notifications` (FCM), `send_sms` (Twilio), GoDaddy SMTP | Reuse FCM and SMTP. Firebase for `com.sanand.bypass` still to be created |
| Payments | Org pay engine only; no gateway | MVP: cash and UPI QR, confirmed by the pilot. Razorpay later |
| Mobile | Org-driver app: sign-in, home with trips panel, pull out/in, trips, trip run (steps, no-show, passenger signature), open trips, documents, profile change requests, earnings, support tickets, emergency sheet, demo mode | Keep every feature, redesign it, add Passenger and Pilot modes |

## Findings that shape the design

- **One login holds one role today.** `users.uuid` is unique, so a login has a single `user_type` and a single org. A new `account_roles` table lists each login's roles instead of changing `users` and every RLS rule.
- **Everything existing is org-scoped.** Public rides have no org, so they live in their own `mobility` schema, with access based on rider or pilot identity.
- **There is no geographic search.** Nearest-pilot matching needs PostGIS and an index on the pilot's live position.
- **Super Admin is a separate app (the root console).** It stays that way. Its pages call the portal's platform API, so new admin features are new API routes plus new console pages. Access is decided on the server by `platform_admins` + MFA.
- **The Android app still shows US units in places:** miles on the odometer, "Call 911" and "$" in some texts. The redesign switches to km, 112 and ₹.
- **Ride OTPs are shown in the app.** SMS in India needs DLT registration, so the passenger's app shows a 4-digit code and the pilot enters it.
- **Push is a hard dependency for Quick Ride.**

## Reference products

Read from uber.com/in, olacabs.com and rapido.bike on 18 Dec 2026. blablacar.in refuses automated reading, so its row is from widely known behaviour.

| Product | What their site says | In ByPass |
|---|---|---|
| Uber | Pickup now with prices first; Reserve up to 90 days ahead; same-day item delivery; GPS-tracked rides; emergency button, Share My Trip, anonymous calls, insurance; driver screening | Quick Ride, parcels, tracking, pilot verification. Reserve, SOS, trip sharing and masked calls come after the MVP |
| Ola | Bikes, autos, sedans, SUVs; Daily, Outstation, Rental; Ola Money, Postpaid+; driver partner sign-up | Vehicle types with a fare per type. Outstation/rental later |
| BlaBlaCar | (Not readable.) Drivers publish trips with seats and a price per seat; passengers search and book | Scheduled rides and seat booking |
| Rapido | Bike taxi, auto and cab; separate Customer and Captain apps; Safety section | Pilot and passenger modes in one app |

## Architecture

```
Supabase Auth (one login, MFA, Apple, Google)
        │
public.account_roles  (organization | pilot | passenger | super_admin)
        │
 ┌──────┴──────────────────────────┐
Organization product (unchanged)   mobility module (new)
 org staff, drivers, passengers,    pilots, vehicles, scheduled rides,
 trips, billing                     bookings, quick ride + parcel requests,
                                    OTP, tracking, payments
        │                                   │
        └──────── Portal API /api/v1 ───────┘
                  ├─ /api/v1/mobility/*   (new, role-checked on the server)
                  ├─ /api/v1/platform/*   (Super Admin, used by the root console; adds /mobility)
                  └─ edge function: quick-ride dispatch (PostGIS match + FCM)
Shared: Ola Maps · FCM · GoDaddy SMTP · Supabase Storage · Realtime · Razorpay (after the MVP)
```

## Database changes (all additive)

The final design, with columns, access rules per role, state diagrams and the API contract, is in [mobility-design.md](mobility-design.md). Its section 2 lists where it refines this plan.

Every table has RLS. State changes are database functions, so seats can't be oversold and two pilots can't accept the same request. These functions are: book a seat, accept a request, check an OTP, complete.

| Table | Holds | Who can see it |
|---|---|---|
| `public.account_roles` | Login → role, status (pending, active, suspended) | Self; Super Admin |
| `mobility.pilot_profiles` | Verification, licence, quick ride / parcel on, online, live position (PostGIS), rating | Self; Super Admin; riders see a public subset |
| `mobility.pilot_vehicles` | Type (bike, auto, car), registration, seats, colour | Self; Super Admin; booked riders |
| `mobility.pilot_documents` | Licence, RC, insurance, photo (Storage), review result | Self; Super Admin |
| `mobility.passenger_profiles` | Saved places, emergency contact, rating | Self; Super Admin |
| `mobility.scheduled_rides` | From, to, departure, ETA (Ola, traffic), route, seats, price per seat, status | Public while open; pilot; Super Admin |
| `mobility.ride_bookings` | Ride, passenger, seats, pickup/drop points, fare, status, OTP hash | That passenger and pilot; Super Admin |
| `mobility.ride_requests` | Quick ride or parcel: pickup, drop, estimate, status, pilot, OTP hashes | Requester and assigned pilot; Super Admin |
| `mobility.request_offers` | Pilots offered a request and their answer | Offered pilot; Super Admin |
| `mobility.parcel_details` | Sender, receiver, phone, size, weight, notes, pickup/delivery photos | Requester and pilot; Super Admin |
| `mobility.trip_positions` | Live positions during an active ride (kept 30 days) | Rider and pilot of that ride; Super Admin |
| `mobility.fare_rules` | Per vehicle type and city: base, per km, per minute, minimum | Everyone reads; Super Admin edits |
| `mobility.payments` | Amount, method (cash, UPI QR; card later), collected by, status, refunds; Razorpay ids later | Payer and pilot; Super Admin |
| `mobility.trip_messages` | Chat messages per trip (text, location, voice note), sender, read time | The people on that trip; Super Admin and support |
| `mobility.audit_log` | Every status change, OTP check and admin action | Super Admin |

Migrations follow the existing routine:
1. Write the migration with a rollback.
2. Rehearse it in a transaction.
3. Apply it only with approval.
4. Verify.

## Workflows

**Sign-up and roles**
1. Sign up in the app with Google (Android) or Apple/Google (iOS), then add a mobile number, city and emergency contact. Choose Pilot and/or Passenger.
2. Google and Apple have already verified the email, so there is no code step.
3. A passenger is active at once. A pilot completes licence, vehicle and documents, then waits for Super Admin approval.
4. The other role can be added later with the same login. The switcher appears once there are two roles.

**Scheduled ride / ride sharing**
1. The pilot enters from, to, departure time, seats and price per seat.
2. The server gets Ola's route and traffic-aware duration, and stores the ETA.
3. Passengers search by route and date, book seats (atomic) and pay.
4. On the day, the pilot picks up each passenger with their OTP and drops them off. Both sides track live.

**Quick Ride**
1. The pilot turns Quick Ride on. While it's on, the app sends its position every few seconds.
2. The passenger enters pickup and drop, and sees a fare estimate per vehicle type.
3. The server finds the nearest online verified pilots (PostGIS, about 3 km, widening if needed). It pushes the offer to a few pilots at a time, for about 20 seconds each.
4. The first pilot to accept wins. With no pilot after about 2 minutes, the passenger is told.
5. The ride then runs: arrive, OTP, ride, complete, pay, receipt.

**Parcel delivery**
1. Inside Quick Ride, the passenger chooses Parcel and enters the receiver's name and phone, size, weight, notes and an optional photo.
2. Only pilots with parcels turned on (and an eligible vehicle) get the offer.
3. At pickup: the sender's OTP and a photo. At delivery: the receiver's OTP and a photo. The receiver gets the OTP by email/SMS or a tracking link.
4. The sender and receiver can both follow a tracking link.

**OTP rules**
- 4 digits per pickup and per drop, stored only as a hash.
- Checked on the server, with 5 tries before the code locks.
- Every check is written to `audit_log`.

**Chat**
1. A Chat button sits next to Call on every trip, for both sides.
2. It has quick replies ("I've arrived", "Running 5 min late"), location sharing and voice notes.
3. Messages are delivered with Supabase Realtime and push. They're stored with the trip, visible to support, and never show phone numbers.

**Super Admin (root console)**
1. Sign in to the root console, then the required MFA (as today).
2. The server checks `platform_admins` on every request.
3. New console sections:
   - pilot verification queue;
   - fare rules;
   - live rides and requests;
   - refunds and disputes;
   - pilot and passenger accounts (suspend, restore).
   These sit next to the existing organizations, trips, billing and tickets pages.
4. Admins:
   - `bypass@sanandinfotech.com` and `sushil.chandra@sanandinfotech.com`: new logins with a temporary password and MFA.
   - `sanand.infotech@gmail.com`: already an admin.

## APIs (`/api/v1/mobility`, same API key + session check as today)

| Group | Routes |
|---|---|
| Account | `POST /onboarding` (mobile, city, emergency contact, roles) · `GET /me` · `POST /roles` · `PATCH /profile` |
| Pilot | `POST /pilot/onboarding` · `POST /pilot/documents` · `PATCH /pilot/availability` · `POST /pilot/location` |
| Scheduled | `POST /rides` · `GET /rides/search` · `POST /rides/{id}/book` · `POST /rides/{id}/start` · `POST /bookings/{id}/cancel` |
| Quick ride / parcel | `POST /estimate` · `POST /requests` · `POST /requests/{id}/accept` · `/reject` · `/arrived` · `/verify-otp` · `/complete` · `/cancel` |
| Payments | `POST /payments/order` · `POST /payments/webhook` · `GET /payments/history` |
| Chat | `GET /trips/{id}/messages` · `POST /trips/{id}/messages` · `POST /trips/{id}/messages/read` |
| Super Admin (root console) | existing `/platform/*` plus `/platform/mobility/*` (pilot reviews, fare rules, rides, refunds, accounts) |

Live status and pilot positions use Supabase Realtime.

## 15-day plan

Each day ends with code on a feature branch and something to try. Database changes reach production only with approval.

### Day 1: decisions, branches, app redesign foundation
- [x] Explore the existing Android app (every org-driver screen, in demo mode)
- [x] Redesign every screen for org driver, pilot and passenger on the design canvas
- [x] Settle the decisions (above) and record them in this plan
- [x] Create the `bypass` branch from `main`; feature branches from `bypass`
- [x] Android: new theme foundation (colours, Inter font, pill buttons, dark mode), with no change to behaviour
- [ ] Sanand: Firebase project (Android and iOS apps) and an APNs key (iOS); Apple and Google sign-in keys
- [x] Payments decided: cash and UPI QR for the MVP, Razorpay on hold
- [ ] Sanand: request a legal review; confirm the launch city and vehicle types
- **Done when:** decisions are recorded, external accounts are started and the Android app runs with the new theme

### Day 2: architecture, data design, org screens restyled
- [ ] Android: restyle the org-driver screens to the new design (home, trips, trip run, account), fix the units (km, 112, ₹)
- [x] Final table design and an RLS matrix per role: [mobility-design.md](mobility-design.md)
- [x] State diagrams: booking, quick ride request, parcel
- [x] API contract, fare formula, matching settings
- **Done when:** the design is approved

### Day 3: database
- [x] Migrations: PostGIS, `account_roles`, `mobility` schema, RLS, state-change functions, plus rollbacks (`20261225000100` to `000400`)
- [x] Rehearse locally: all four apply on the e2e stack, and the rollbacks leave `public` unchanged
- [x] Rehearse on production in a transaction; apply with approval (applied 2026-12-18; the Data API exposes `mobility`, anon is refused)
- [x] RLS tests for every role: `tests/e2e/supabase/tests/mobility_rls.test.sql` (71 checks pass)
- **Done when:** the schema is live and the RLS tests pass

### Day 4: registration and accounts
- [x] Android: Google is the only social sign-in (Apple removed from Android); a new Google login opens onboarding
- [ ] Google provider setup: OAuth clients in Google Cloud, Google provider in Supabase (Apple is set up with the iOS work)
- [x] Onboarding API: `GET /api/v1/mobility/me`, `POST /onboarding` (mobile, city, emergency contact, roles), `GET /cities`
- [x] Add-role and profile editing API: `POST /api/v1/mobility/roles`, `PATCH /profile`
- [x] Role switcher in the app (also in the office driver's Account tab)
- [x] Android: welcome, onboarding (mobile, city, emergency contact), choose roles, role switcher, profile editing
- [x] iOS: the same sign-up screens with Sign in with Apple and Google (Apple and the iOS Google client still need setting up)
- **Done when:** a new person can sign up in the app as passenger and pilot

### Day 5: Super Admin in the root console
- [x] `/api/v1/platform/mobility/*` routes in the portal API (pilots, documents, accounts, fare rules)
- [x] Root console: pilot verification queue, fare rules editor, pilot and passenger accounts
- [x] Migration `20261226000100_mobility_admin_documents`: private `mobility-documents` bucket, account suspension, fare-rule versions (local; production pending approval)
- [ ] Set up the 3 admin logins (needs the 3 email addresses; production write)
- **Done when:** all 3 addresses can use the new console pages after MFA, and nobody else can

### Day 6: pilot onboarding
- [x] Pilot profile, vehicles, document upload and review (API and web)
- [x] Android: sign-up, role switcher, pilot onboarding (sign-up and switcher on Day 4)
- [x] iOS: pilot onboarding (done on Day 13: details form, document photos through one-time upload links, submit, sent-back reasons)
- **Done when:** a pilot can apply on Android and be approved in the root console

### Day 7: scheduled rides, backend (API)
- [x] Quote with the Ola route and the seat price cap, publish, search (5 km at both ends), atomic seat booking, cancel (passenger, pilot, whole ride)
- [x] Start, OTP pickup (wrong-code count and lock), drop with the payment record, no-show, new code; place search for the apps
- [x] Booking emails: seat booked, booking cancelled, ride cancelled (no codes or contact details)
- [x] Migration `20261227000100_mobility_ride_search` (local; production pending approval)
- [ ] Web pages for pilot and passenger: moved to Day 13, then left out of it (the iOS app came first); still not built
- **Done when:** publish, book, pick up and drop work end to end through the API (done locally: 45 API calls plus live-tracking and email checks, all passing)

### Day 8: scheduled rides, mobile
- [x] Android pilot: offer a ride (place search or current location, day, time, route and price check, seats, price within the cap), my rides, start, pickup code, drop, no-show, cancel
- [x] Android pilot: position shared with booked passengers while a ride is under way (foreground location service, `mobility.ping` every 5 s; stops at the last drop)
- [x] Android passenger: find a ride, book (cash or UPI), my bookings, pickup code kept on the phone with "Get a new code", cancel, live map of the pilot
- [x] iOS: the same screens (done on Day 13)
- **Done when:** the same flow works on Android (done on the emulator against the local stack: offer, book, start, wrong and right code, drop, cancel and rebook, live tracking)

### Day 9: Quick Ride, backend
- [x] Fare estimate, request, PostGIS matching (`/estimate`, `/requests`, `mobility.nearby_pilots`)
- [x] Dispatch + push, offers with expiry, first-accept-wins lock (5 s cron in the database; `mobility-push` edge function sends FCM from an outbox)
- [x] Realtime status (private channels `mobility:pilot:<id>` and `mobility:request:<id>`)
- **Done when:** simulated pilots receive and accept requests, with no double accepts under load (done locally: 15 simulated pilots, 10 passengers; the race and a load run of 1,000+ accept calls gave exactly one winner per request; 47 API checks, 17 Realtime checks and the push pipeline all pass)

### Day 10: Quick Ride, mobile
- [x] Android pilot availability and incoming-request screen (online switch, position every 10 s while online and 5 s on a trip, offers polled every 4 s and on push, 20 s countdown, accept or decline)
- [x] Passenger: request, searching, pilot on the map, OTP, complete (price per vehicle with pilots nearby, cash or UPI, code kept on the phone, cancel until on board)
- [x] Push: device token saved to `mobility.push_tokens`, channels `mobility_offers` and `mobility_trips`, removed on sign-out
- **Done when:** a full quick ride runs between two emulators (done against the local stack: request, offer with countdown, accept, arrive refused when 450 m away, wrong then right code, trip with the pilot on the passenger's map, end; payment recorded as due)

### Day 11: parcel delivery and OTP
- [x] Parcel details, eligible-pilot filter (size, weight up to the city's limit, receiver, contents; only pilots with "Parcels too" on are counted and offered; the city needs an active `parcel` fare rule)
- [x] Pickup and delivery OTP and photos, receiver tracking link, audit log (photos go to a private bucket through one-time upload links; the receiver's page `/track/parcel/{token}` needs no login and gets the delivery code from the `#` part of the link; 5 wrong codes lock it until the sender gets a new one; every code attempt is in `mobility.audit_log`)
- [x] Trip chat: messages table, API, Realtime and push; chat screens on Android for pilot and passenger or sender, on quick trips, parcels and shared rides (text, six quick replies, share location; phone numbers masked; closes 24 h after the trip)
- [ ] Chat for org trips: not built. Org passengers don't have ByPass accounts, so Sanand needs to decide how they would join (for example a web chat behind the tracking link)
- **Done when:** a parcel runs end to end, wrong-OTP lockout works, and both sides can chat on a trip (done against the local stack on two emulators: parcel request with receiver, offer to the parcel pilot only, chat both ways with a masked phone number and a shared location, pickup photo and code, arrive at the drop refused when far away, 5 wrong delivery codes then locked, new code from the sender, delivered with a photo; payment due; the sender opens both photos)
- Fixed on the way: a pilot standing still stopped sending their position (the location service only reports after 10 m of movement), so after 30 s dispatch skipped them. The app now re-sends the last position every 10 s online and 5 s on a trip

### Day 12: payments
- [x] Cash and UPI QR: pilot Collect screen (sample QR for now), Collect marks the fare paid, passenger sees it paid (the QR is drawn on the phone and labelled "sample, not a real account" until pilots have UPI IDs or Razorpay is added; the pilot confirms by hand; the passenger's trip screen and receipt update within 5 s, and a push is queued)
- [x] Receipts, history, refunds from the root console; pilot earnings view (receipt numbers `BP-000042`; passenger "Payments and receipts"; pilot "Earnings" for today, this week and this month with commission taken off and a "Still to collect" list; root console Payments page with status tabs, search and refund, waive, dispute or mark collected, always with a reason; every change audited)
- **Done when:** a test payment and a refund are recorded correctly (done against the local stack on two emulators: a parcel fare collected by UPI with the sample QR, the sender's open receipt changed to Paid, refunded through the console API with a reason, both receipts show Refunded and the reason, refunded can't be changed again; a ride's fare collected in cash from the trip screen, the passenger's trip screen changed to Paid, earnings ₹78 − ₹7.80 = ₹70.20 with the refund shown apart)

### Day 13: iOS and web parity
- [ ] iOS: new design. Not done: the iOS app still uses the old theme (yellow buttons, Poppins, ink #141E32). It was ticked here by mistake on Day 13 and corrected on 2026-12-19
- [x] iOS: role switcher, passenger and pilot flows, quick ride, parcel, chat, payments (same portal API and rules as Android: pilot application and documents; offer, find, book and run shared rides with live tracking; Quick Ride request, online switch with position every 10 s and 5 s on a trip, 20 s offers, pickup code; parcels with photos, receiver link and delivery code; trip chat with quick replies and location; Collect with the sample UPI QR, receipts, payment history and pilot earnings; mobility push through FCM on the `ios` platform; codes kept on the phone and cleared on sign-out)
- [x] Unit tests: `Tests/UnitTests/MobilityTripsTests.swift`, the Android pilot, rides, quick, payments and parcel/chat cases ported (36 tests; iOS 47/47)
- [x] Simulator runs against the local stack: `Tests/UITests/MobilityLocalUITests.swift`, the app on one side and the API on the other (skipped unless the local settings are passed in; see the file). Pilot quick ride from offer to cash collected and earnings; passenger following a quick ride, chatting and seeing it paid; pilot running a shared ride from start to drop. 3/3 passing
- Fixed on the way: Accept on a new offer was disabled for its first frame; the code box now closes the number pad once 4 digits are in (it hid the button below); a shared-ride booking card hid its code field and buttons from VoiceOver and tests
- Not run on the simulator: parcels (needs camera or library photos), pilot onboarding uploads, and the passenger's own search and booking screens (place search needs the Ola keys, which the local stack doesn't have). Push and background location need a real iPhone with the APNs key and Firebase iOS app set up
- [ ] Web pages for pilot and passenger: not built (left out to finish iOS)
- **Done when:** the same flows pass on the iOS simulator (done for quick rides and shared rides on 2026-12-19; see the limits above)

### Day 14: testing and security
- [x] Unit tests: state changes, OTP, fares, matching (`tests/e2e/supabase/tests/mobility_flows.test.sql`, 81 database checks: matching radius, freshness, vehicle type and parcel flag; refused state changes; payments, refunds and earnings; parcel codes, lockout and tracking link expiry. Fares and the portal side stay in the portal's unit tests)
- [x] RLS tests per role; API authorization tests (RLS, grants, definer `search_path` and private buckets checked in the same file; `tests/e2e/api/mobility-api.test.mjs` signs in as passenger, pilot, outsider and platform admin and calls 54 mobility routes plus 13 console routes: signed out, wrong role, another person's trip, quote, document or payment)
- [x] Two-device runs; dispatch load test (two-device runs were done on Days 10 to 12 and were not repeated: only the earnings route changed since. `tests/e2e/load/dispatch-load.mjs`: 100 pilots and 150 passengers at once, every pilot matched once, no request accepted twice, no 5xx)
- [x] Security review: OTP brute force, location privacy, webhook signatures (`docs/mobility-security-review.md`. No webhook exists yet: Razorpay comes later, and the review lists what it must do)
- **Done when:** all tests are green and the security findings are fixed (done on 2026-12-19: database 263/263, API 35/35, portal 470/470, console 13/13, Android 196/196, iOS 11/11, edge functions 17/17; six findings fixed, see the review)

### Day 15: validation and handover
- [x] Full local end-to-end run on 2026-12-19, after Day 13 was merged (fresh local database from the migrations; no production calls):
  - Database 263/263; API 35/35 (driver 24, mobility 11); dispatch load with 100 pilots and 150 passengers: no double trips or accepts, no 5xx, 100/100 matched (the test's accept rounds were raised from 8 to 20: with every pilot accepting at once, 8 rounds left 2 or 3 pilots unmatched on some runs)
  - Web: portal unit 470/470, console 13/13, both type-check clean. In headless Chrome: the receiver's parcel tracking page (code from the link, steps, route, pilot; an unknown link shows "This link isn't active") and the console's pilot reviews, fares, payments and people pages with live local data
  - iOS: unit 47/47; office-driver UI flows 18/18; mobility flows on the simulator 3/3 (see Day 13)
  - Android: unit 196/196
  - Across phones: iOS passenger with the Android pilot (offer, accept, chat both ways, arrive, pickup code, trip, cash collected, shown as paid on iOS: `test4PassengerWithAndroidPilot`, with the Android side driven over adb), and the iOS pilot with the Android passenger following the same ride to "Paid"
  - Fixed: a completed ride was headed "Arrived" for the passenger on both apps; it now says "Trip complete". An office-driver UI test still expected old wording ("Stay online")
- [ ] Testing with Sanand on test accounts; fixes
- [ ] Guide and help articles
- [ ] Release builds for Android and iOS; go/no-go list
- **Done when:** sign-off is given and the builds are ready for internal testing

## Risks

| Risk | Impact | Mitigation |
|---|---|---|
| Legal (aggregator rules) | Private vehicles carrying paying riders may need permits or state approval | Legal review on day 1; one city first; cost-sharing framing if advised |
| 15 days for web + Android + iOS | Tight for this scope | MVP scope below; anything at risk moves out instead of being rushed |
| Push not delivered | Quick Ride offers missed | Firebase/APNs on day 1; the app also listens on Realtime while Quick Ride is on |
| Payment gateway approval | Razorpay KYC can take days | Not needed for the MVP: cash and UPI QR only |
| Map API cost | Ola calls on every estimate and match | Cache routes; straight-line pre-filter before the distance matrix; rate limits |
| Location privacy | Live positions are sensitive | Shared only during an active ride with that rider; deleted after 30 days |
| Regression in the org product | Existing clients affected | Separate schema; no existing table changed; existing tests before each merge |
| Fake pilots or fraud | Safety and trust | Verification before going live; OTPs; audit log; suspend from the root console |

## Scope

**In the MVP**
- Sign-up with Pilot and Passenger roles through Google (Android) or Apple/Google (iOS), and the role switcher
- Super Admin features in the root console for the 3 addresses
- Redesigned Android and iOS apps for every role
- In-app chat on every trip
- Pilot verification
- Scheduled rides with seat booking
- Quick Ride with nearby matching
- Parcel delivery with OTP and photos
- Live tracking and tracking links
- Cash and UPI QR
- Root console, portal APIs, Android and iOS

**After the MVP**
- Razorpay (in-app UPI, cards, wallets)
- Ratings and reviews
- Masked calling
- SOS and trip sharing with trusted contacts
- Reserving a quick ride ahead of time
- Outstation and rental packages
- Surge pricing
- Automatic pilot payouts
- SMS OTP (after DLT registration)
- Promo codes and referrals
- More cities
