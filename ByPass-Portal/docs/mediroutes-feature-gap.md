# MediRoutes vs UrbanRoutes portal: feature gap analysis

Reviewed 12 Dec 2026, read-only, from a MediRoutes customer account. No data was changed there. This file records features and behaviour only: no customer data, wording, code or design was copied. We build anything we adopt our own way.

**Key:** ✅ we have it · 🟡 partial · ❌ missing · 📱 also needs the driver app

## 1. Passengers

| MediRoutes | Ours | Gap |
|---|---|---|
| Three-step new-passenger wizard (General info → Additional info → Summary) | 🟡 Single add/edit dialog | Fine as is |
| First / middle / last name, email, **home phone, mobile phone** | 🟡 Name, one phone (on the user record), DOB, client code, home and drop-off address | Separate home / mobile phone |
| **Default capacity type** (AMB / WCH) and **default funding source** on the passenger | ❌ Chosen again on every trip | Prefill new trips from passenger defaults |
| **Notification phone and language** per passenger (German, English, Spanish, Farsi, French, Italian, Mandarin); bulk "populate notification phone from home/mobile" | ❌ | Needed if we add passenger notifications (section 8) |
| "Show default driver" on the passenger | ❌ | Preferred driver, used when assigning |
| Org rules: require phone / require DOB on new passengers | ❌ | Small org setting |
| Passenger's trips from anywhere (Alt+P) | ✅ Passenger profile page | — |

## 2. Trips

| MediRoutes | Ours | Gap |
|---|---|---|
| Create wizard: trip → **Charges** → Summary | 🟡 Create / edit / save-as-new; charge per mile and fixed charge fields | Charges from a funding-source rate card (section 6) |
| **Trip change history** ("who changed what, when") on every trip | ❌ (payments have an audit log, trips don't) | **Add trip audit log + timeline in the trip dialog** |
| **Uncancel** a cancelled trip | ❌ | Restore action |
| **No-show / "dry run"**, confirm or undo; setting to **auto-cancel the return leg** when a no-show is confirmed | 🟡 Cancel and decline flows only | No-show status + automatic return-leg cancellation |
| **Activate will-call** with a time picker and will-call offset | 🟡 Will-call shown, set when editing | One-click "activate will-call" with offset |
| Estimated revenue and distance per trip in lists | ❌ | Show estimated revenue per trip and per day |
| Trip **locking** while another user edits it | ❌ | Lower priority |
| Recurring trips with a look-ahead window (30 days) | ✅ Recurring trips | — |
| Import from brokers (MTM, etc.) | ✅ Import with editable preview | — |
| Round trip as two legs | ✅ (outbound + derived return) | — |

## 3. Dispatch (their Dispatch V2)

| MediRoutes | Ours | Gap |
|---|---|---|
| Trips drawer grouped **Unscheduled / Scheduled / Will Calls / Canceled** with counts and **day revenue** | 🟡 Schedule table, driver filter, show-cancelled toggle | **Status groups with counts and estimated revenue** |
| **Route card per driver**: online/offline, trips done/total, passengers on board, **last stop / next stop**, minutes to empty | 🟡 Live map, Track Record, driver status on Drivers | Driver route cards on Schedule |
| Map with live vehicles beside the board | ✅ Schedule map + Map Overview | — |
| Force trip to route; reorder a route; drafts | 🟡 Assign driver inline | Reordering needs 📱 |
| **Message a driver** + message history | ❌ 📱 | Later, with the driver app |
| **Keyboard shortcuts**: new trip, global search, workday date picker, trip details, cancel trip, help | 🟡 ⌘K search | **Add dispatch shortcuts** |
| Search operators: AND / OR / NOT / "exact phrase" / wildcard / fuzzy | ❌ Plain search | Nice to have |
| Connection-health panel, auto-refresh option | 🟡 Live map refresh | Auto-refresh toggle on Schedule |

## 4. Scheduling rules (their Settings → Dispatch / Automation / Units)

All configurable per company in MediRoutes; ours are fixed or absent.

| Setting | Ours |
|---|---|
| Pickup time from appointment: **fixed offset** or **calculated from distance** | ❌ |
| Pickup offset (min before appointment), will-call offset, **return-trip offset** (min after appointment) | ❌ |
| Auto-arrive distance (driver within X miles = arrived) | ❌ 📱 |
| **Late alert threshold** (minutes) | 🟡 Fixed "late" rule on Home |
| Route optimisation by time or by distance | ❌ |
| Recurring-trip look-ahead days | 🟡 Fixed |
| Round-trip distance normalisation; mileage decimal places; 12/24-hour time | ❌ |
| Auto-cancel return leg on no-show; auto-confirm no-shows | ❌ |

**Gap:** an org-level **Scheduling rules** settings page that trip creation, Schedule and Home use.

## 5. Admin

| MediRoutes | Ours | Gap |
|---|---|---|
| Users & Roles: Admin, Dispatcher, Driver, **Facility User**, **Operations Manager**, Bill Payer; coloured roles | 🟡 Admin / dispatcher / driver | More roles (facility user can book trips for their own patients only) |
| Fleet → **Levels of service** with **load / unload time** (AMB 3 min, WCH 15, STR 30) | 🟡 Space type on trips/vehicles, no timings | Load/unload times feed pickup-time estimates |
| Fleet → **Vehicle types** with capacity configuration | 🟡 Capacity type on vehicle | — |
| Fleet → **Vehicle groups** with colour and **time zone** | 🟡 Vehicle group text | Time zone per group |
| Fleet → **Route setup**: route = driver + vehicle + **weekly shift hours (Mon–Sun)** + smartphone login | 🟡 Driver pull-out / pull-in times | Weekly shift template per driver |
| Inspections (vehicle checklists, published forms, reports) | ❌ 📱 | Later, with the driver app |
| Timekeeping (clock in/out, timecards, report) | 🟡 Shifts from pull-in/out | Time Tracking report from our shift data |

## 6. Funding sources and billing

| MediRoutes | Ours | Gap |
|---|---|---|
| **Billing items**: named charges, type UNIT or MILE, co-pay; e.g. Base rate, Base rate zone 1–3, Mileage | 🟡 Per-trip charge per mile / fixed; default rate on the bill | **Rate card per funding source** (base + per mile + zones), applied to trips automatically |
| Funding-source rules: **authorization required**, copy client code to authorization, **mileage method (routed vs imported miles)**, driver cancel deletes charges, display trip cost to driver, signatures / odometer required 📱 | ❌ Name and contact only | Authorization required + mileage method + charge rules |
| **Lock charges** once a trip is billed | ❌ | Lock after billing |
| Payees, violation sets | ❌ | Low priority |
| EDI / 837 claims, clearing-house details, place of service, diagnostic code | ❌ | Big; only if customers bill Medicaid directly |
| Driver pay | ✅ Ours is ahead (payment runs, payouts, disputes, earnings) | — |

## 7. Dashboard and reports

| MediRoutes | Ours | Gap |
|---|---|---|
| Home: passengers, trips, **late pickups**, **completion %**, **average on-time (OTP)**, total drivers, **total driven miles**, total income vs yesterday | 🟡 Today's trips, needs attention, earnings, shifts, availability | **Add KPI row: late pickups, completion %, on-time, miles, revenue vs yesterday** |
| Dispatch overview: routes, unscheduled trips + value, drivers on road | 🟡 | Covered by status groups (section 3) |
| Reports: Inspection, **Time tracking**, Notification usage, **Driver insights** | 🟡 Reports analysis, billing, runs history, login history | Driver insights (on-time %, late count, miles per driver) |

## 8. Passenger notifications and tracking

| MediRoutes | Ours |
|---|---|
| SMS / email notifications with templates, recipients and triggers; proximity alert ("driver is X minutes away") | ❌ |
| **"Where's My Ride"** public page: driver name, ETA, vehicle and trip status, share trip; white-label logo and colours | ❌ |
| Per-month notification cost report | ❌ |

Valuable but larger: a public tracking page on Vercel, an SMS provider and message templates.

## Recommended order

**Batch 1: portal only, no database changes**
1. Schedule status groups (Unassigned · Assigned · Will call · Cancelled) with counts and estimated revenue.
2. Home KPI row: late pickups, completion %, on-time %, miles driven, revenue vs yesterday.
3. Dispatch keyboard shortcuts (new trip, search, date picker, help overlay).

**Batch 2: small backend migrations**

4. Trip change history: audit table + trigger, and a timeline in the trip dialog.
5. Scheduling rules page: pickup, will-call and return offsets; late threshold; auto-cancel return on no-show. Used when creating trips.
6. Passenger defaults: space type, funding source, preferred driver, home/mobile phone; these prefill new trips.
7. Funding-source rules: authorization required, mileage method, rate card, lock charges once billed.
8. Uncancel, and no-show with automatic return-leg cancellation.

**Batch 3: larger**

9. Passenger notifications + live tracking page.
10. Extra roles (facility user, operations manager).
11. Levels of service with load times; weekly shift templates.
12. Driver insights report.
13. EDI 837.

**Needs the driver app** (out of scope for now): driver messaging, inspections, clock-in, signatures, route reordering.

## Implementation status (December 2026, branch `feature/mediroutes-inspired-features`)

Backend migrations: `20261213000100_vehicle_paperwork_and_assignments`, `20261213000200_dispatch_rules_and_trip_history`, `20261213000300_notifications_tracking_shifts` (each has a rollback in `database/rollbacks/`). The portal reads every new column and table as optional, so it keeps working on a database where they are not applied yet.

| # | Item | Status |
|---|---|---|
| 1 | Schedule status groups with counts and estimated revenue (keys 0–6) | ✅ |
| 2 | Home KPI row vs yesterday | ✅ |
| 3 | Keyboard shortcuts + help overlay (`?`) | ✅ |
| 4 | Trip change history | ✅ Recorded by the portal and API (not a DB trigger, so business logic stays on Vercel); driver progress comes from `actual_time` |
| 5 | Dispatch Rules page (pickup by fixed offset or distance, return / will-call offsets, late threshold, auto-cancel return on no-show, default rates) | ✅ |
| 6 | Passenger trip defaults (space type, funding source, preferred driver, home phone, language) | ✅ |
| 7 | Funding-source rules: authorization required, rate card, co-pay, lock charges once billed | ✅ Mileage method and zone rates not done |
| 8 | Uncancel; no-show with automatic return-leg cancellation; activate will call | ✅ |
| 9 | Passenger notification templates; public "Where's my ride" tracking link | ✅ Templates are stored but **sending is off** until an SMS/email provider is chosen |
| 10 | Extra roles | 🟡 Role presets (Dispatcher, Fleet manager, Intake, Operations lead, View only) over the existing section flags. **Facility user not done**: it needs a new user type and RLS scoped to a facility's own passengers, which the mobile apps would also see |
| 11 | Levels of service with load / unload minutes in pickup suggestions; weekly shift pattern per driver | ✅ |
| 12 | Driver insights (completion %, on-time %, late pickups, no-shows, estimated revenue) in Reports → Drivers | ✅ |
| 13 | EDI 837P | 🟡 **Draft** file from a funding-source invoice (test interchange, common NEMT HCPCS codes, no diagnosis codes). Check with the payer's clearinghouse before sending |
| — | Driver-app items (messaging, inspections, clock-in, signatures, route reordering) | Not started (mobile apps out of scope) |
