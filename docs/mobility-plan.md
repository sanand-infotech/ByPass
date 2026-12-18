# ByPass mobility plan: pilots, passengers, rides and parcels

**Status:** proposal for approval. Nothing below has been built yet.
**Date:** 18 Dec 2026.
**Scope:** web portal, Android, iOS, backend.

## Summary

One ByPass login serves three account types: organization, pilot (driver) and passenger.

- **Pilots** publish scheduled trips (ride sharing) and take Quick Rides and parcel deliveries.
- **Passengers** book seats, request rides and parcels, and track them.
- **Super Admin** moves into the existing portal.

All of this is a **new, separate module** next to the organization product, which stays exactly as it is.

This is planned as a 15-working-day MVP. It needs the decisions below on day 1, and the external accounts (payments, Firebase, legal) started the same day.

## Decisions (recommended choice first)

1. **Payments: Razorpay (UPI, cards, wallets) and cash.**
   - PayPal no longer processes domestic INR payments inside India (since 2021).
   - Keep PayPal only for international cards later.
2. **Super Admin: inside the portal at `/admin`.**
   - Add a "Super Admin sign-in" option on the portal login.
   - Move the root console pages there.
   - Retire `bypass-console` once the portal version does everything it does.
3. **Public sign-up: Pilot and Passenger only.**
   - Organizations stay created from the backend, as today.
   - An org user sees "Organization" in the role switcher only if Super Admin created them.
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

## What exists today (audit)

This comes from a read-only review of:
- ByPass-Portal;
- the root console (`ByPass/`);
- ByPass-Backend: 26 migrations and 8 edge functions;
- the Android and iOS apps;
- the live ByPass database: 44 tables, currently 1 org, 1 user, and no drivers, passengers or trips.

| Area | Today | Reuse |
|---|---|---|
| Login | Supabase Auth: email/password, forgot password, MFA. Google sign-in is wired in the app | One login for every role. Add sign-up, email/phone verification and Microsoft sign-in |
| Profiles | `users`: one row per login (`uuid` unique), one `user_type`, one `org_id` | Keep as the shared profile. Roles move to `account_roles` |
| Organizations | Staff, drivers, passengers, trips and billing, isolated per org by RLS (`rls_is_org_staff` and similar) | Unchanged |
| Super Admin | `platform_admins` + root console + platform API (MFA required). Only sanand.infotech@gmail.com today | Same table and API; pages move into the portal |
| Maps | Ola Maps server-side (directions, distance matrix, autocomplete, geocoding), Stadia tiles; osmdroid (Android), MapKit (iOS) | Traffic-aware ETA, fares and matching |
| OTP / tracking | `trips.pick_up_otp`, `trip_tracking_links`, driver location history | Same ideas, rebuilt without org scoping |
| Push / SMS / email | `trips_notifications` (FCM), `send_sms` (Twilio), GoDaddy SMTP | Reuse FCM and SMTP. Firebase for `com.sanand.bypass` still to be created |
| Payments | Org pay engine only; no gateway | New: Razorpay |
| Mobile | Driver-only sign-in, trip run, shifts, earnings, support, mock mode | Keep; add Passenger and Pilot modes |

## Findings that shape the design

- **One login holds one role today.** `users.uuid` is unique, so a login has a single `user_type` and a single org. A new `account_roles` table lists each login's roles instead of changing `users` and every RLS rule.
- **Everything existing is org-scoped.** Public rides have no org, so they live in their own `mobility` schema, with access based on rider or pilot identity.
- **There is no geographic search.** Nearest-pilot matching needs PostGIS and an index on the pilot's live position.
- **Super Admin is a separate app today.** Its pages already call the portal's platform API, so moving them into the portal is re-hosting, not a rewrite. Access is decided on the server by `platform_admins` + MFA.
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
Supabase Auth (one login, MFA, Google, Microsoft)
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
                  ├─ /api/v1/platform/*   (Super Admin, now also /mobility)
                  └─ edge function: quick-ride dispatch (PostGIS match + FCM)
Shared: Ola Maps · FCM · GoDaddy SMTP · Supabase Storage · Realtime · Razorpay (new)
```

## Database changes (all additive)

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
| `mobility.payments` | Amount, method (cash, UPI, card), Razorpay ids, status, refunds | Payer and pilot; Super Admin |
| `mobility.audit_log` | Every status change, OTP check and admin action | Super Admin |

Migrations follow the existing routine:
1. Write the migration with a rollback.
2. Rehearse it in a transaction.
3. Apply it only with approval.
4. Verify.

## Workflows

**Sign-up and roles**
1. Sign up on web or app (name, email, mobile, password) and choose Pilot and/or Passenger.
2. Verify the email with a 6-digit code.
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

**Super Admin**
1. Use "Super Admin sign-in" on the portal login, then the required MFA.
2. The server checks `platform_admins` on every request.
3. The admin area covers the pilot verification queue, fare rules, live rides, refunds and disputes, and the old console pages.
4. Admins:
   - `bypass@sanandinfotech.com` and `sushil.chandra@sanandinfotech.com`: new logins with a temporary password and MFA.
   - `sanand.infotech@gmail.com`: already an admin.

## APIs (`/api/v1/mobility`, same API key + session check as today)

| Group | Routes |
|---|---|
| Account | `POST /signup` · `POST /verify-email` · `GET /me` · `POST /roles` · `PATCH /profile` |
| Pilot | `POST /pilot/onboarding` · `POST /pilot/documents` · `PATCH /pilot/availability` · `POST /pilot/location` |
| Scheduled | `POST /rides` · `GET /rides/search` · `POST /rides/{id}/book` · `POST /rides/{id}/start` · `POST /bookings/{id}/cancel` |
| Quick ride / parcel | `POST /estimate` · `POST /requests` · `POST /requests/{id}/accept` · `/reject` · `/arrived` · `/verify-otp` · `/complete` · `/cancel` |
| Payments | `POST /payments/order` · `POST /payments/webhook` · `GET /payments/history` |
| Super Admin | existing `/platform/*` plus `/platform/mobility/*` (pilot reviews, fare rules, rides, refunds) |

Live status and pilot positions use Supabase Realtime.

## 15-day plan

Each day ends with code on a feature branch and something to try. Database changes reach production only with approval.

### Day 1: audit sign-off and decisions
- [ ] Walk through this plan and settle the 8 decisions
- [ ] Open Razorpay (test mode), Firebase (Android), APNs key (iOS)
- [ ] Request legal review; agree on the launch city and vehicle types
- **Done when:** decisions are recorded and external accounts are started

### Day 2: architecture and data design
- [ ] Final table design and an RLS matrix per role
- [ ] State diagrams: booking, quick ride request, parcel
- [ ] API contract, fare formula, matching settings
- **Done when:** the design is approved

### Day 3: database
- [ ] Migrations: PostGIS, `account_roles`, `mobility` schema, RLS, state-change functions, plus rollbacks
- [ ] Rehearse locally, then on production in a transaction; apply with approval
- [ ] RLS tests for every role
- **Done when:** the schema is live and the RLS tests pass

### Day 4: registration and accounts
- [ ] Sign-up API and web pages, email verification
- [ ] Google and Microsoft sign-in
- [ ] Add-role and role switcher, profile editing
- **Done when:** a new person can sign up as passenger and pilot on the web

### Day 5: Super Admin in the portal
- [ ] "Super Admin sign-in" option and the `/admin` area
- [ ] Move the root console pages
- [ ] Pilot verification queue, fare rules editor
- [ ] Set up the 3 admin logins
- **Done when:** all 3 addresses reach `/admin` after MFA, and nobody else does

### Day 6: pilot onboarding
- [ ] Pilot profile, vehicles, document upload and review (API and web)
- [ ] Android: sign-up, role switcher, pilot onboarding
- **Done when:** a pilot can apply on Android and be approved in `/admin`

### Day 7: scheduled rides, backend and web
- [ ] Publish with the Ola ETA, search, atomic seat booking, cancel
- [ ] Booking emails; web pages for pilot and passenger
- **Done when:** publish and book work end to end on the web

### Day 8: scheduled rides, mobile
- [ ] Android pilot: publish, my rides, start, OTP
- [ ] Android passenger: search, book, my bookings, live track
- **Done when:** the same flow works on Android

### Day 9: Quick Ride, backend
- [ ] Fare estimate, request, PostGIS matching
- [ ] Dispatch edge function + push, offers with expiry, first-accept-wins lock
- [ ] Realtime status
- **Done when:** simulated pilots receive and accept requests, with no double accepts under load

### Day 10: Quick Ride, mobile
- [ ] Android pilot availability and incoming-request screen
- [ ] Passenger: request, searching, pilot on the map, OTP, complete
- **Done when:** a full quick ride runs between two emulators

### Day 11: parcel delivery and OTP
- [ ] Parcel details, eligible-pilot filter
- [ ] Pickup and delivery OTP and photos, receiver tracking link, audit log
- **Done when:** a parcel runs end to end, and wrong-OTP lockout works

### Day 12: payments
- [ ] Cash and Razorpay (test mode): order, checkout on app and web, webhook
- [ ] Receipts, history, refunds from `/admin`; pilot earnings view
- **Done when:** a test payment and a refund are recorded correctly

### Day 13: iOS and web parity
- [ ] iOS: role switcher, passenger and pilot flows, quick ride, parcel, payments
- [ ] Web dashboards for passengers and pilots
- **Done when:** the same flows pass on the iOS simulator

### Day 14: testing and security
- [ ] Unit tests: state changes, OTP, fares, matching
- [ ] RLS tests per role; API authorization tests
- [ ] Two-device runs; dispatch load test
- [ ] Security review: OTP brute force, location privacy, webhook signatures
- **Done when:** all tests are green and the security findings are fixed

### Day 15: validation and handover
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
| Payment gateway approval | Razorpay KYC can take days | Start day 1; build in test mode; cash works without it |
| Map API cost | Ola calls on every estimate and match | Cache routes; straight-line pre-filter before the distance matrix; rate limits |
| Location privacy | Live positions are sensitive | Shared only during an active ride with that rider; deleted after 30 days |
| Regression in the org product | Existing clients affected | Separate schema; no existing table changed; existing tests before each merge |
| Fake pilots or fraud | Safety and trust | Verification before going live; OTPs; audit log; suspend from `/admin` |

## Scope

**In the MVP**
- Sign-up with Pilot and Passenger roles, the role switcher, Google and Microsoft sign-in
- Super Admin in the portal for the 3 addresses
- Pilot verification
- Scheduled rides with seat booking
- Quick Ride with nearby matching
- Parcel delivery with OTP and photos
- Live tracking and tracking links
- Cash and Razorpay
- Web, Android and iOS

**After the MVP**
- Ratings and reviews
- In-app chat and masked calling
- SOS and trip sharing with trusted contacts
- Reserving a quick ride ahead of time
- Outstation and rental packages
- Surge pricing
- Automatic pilot payouts
- SMS OTP (after DLT registration)
- Promo codes and referrals
- More cities
