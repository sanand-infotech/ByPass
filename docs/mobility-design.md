# ByPass mobility: data design, states and API contract

Day 2 of [the mobility plan](mobility-plan.md). This is the design that day 3 (database) and later days build from.
Status: **draft for approval**, 18 Dec 2026.

Everything here is additive. No existing table, function or policy is changed or dropped.

## 1. What the live database gives us

Read-only review of the ByPass database (`xyizsznonwajgxjrakff`) on 18 Dec 2026:

| Fact | Effect on the design |
|---|---|
| A login is `auth.users`. `public.users` maps it (`uuid`) to one org profile with one `user_type` (`desktop`, `passenger`, `driver`) | Pilots and passengers have no org, so they do **not** get a `public.users` row. Their profile is keyed by `auth.uid()` |
| `public.is_platform_admin()` checks `platform_admins.user_id = auth.uid()`. The platform API also requires two-step sign-in (aal2) and uses the service role | Super Admin reads and writes mobility data the same way: through `/api/v1/platform/mobility/*` |
| An event trigger turns RLS on for new tables, but only in `public` | Every `mobility` table enables RLS explicitly in its migration |
| PostGIS 3.3.7, `pg_cron` 1.6.4 and `pg_net` are available, not installed | Installed on day 3 (into the `extensions` schema), with approval |
| The portal API answers `{ ok: true, data }` or `{ ok: false, error: { message, code } }`, and checks `x-api-key` plus the Supabase session | The mobility API uses the same envelope and the same checks |

## 2. Changes from the plan

These refine the approved plan. Each is open for Sanand's approval.

1. **Roles live in `mobility.account_roles`, not `public.account_roles`.**
   - The `public` schema stays untouched, so org RLS, the portal's generated types and the org apps can't be affected.
   - The Organization role is not stored. It's read from `public.users` (an active row for that login).
   - Super Admin is not stored either. It's read from `platform_admins`.
2. **Money is stored in paise (whole numbers).** ₹131.40 is `13140`. This avoids rounding errors.
3. **Chat uses threads with a participant list.** Access is then one simple rule: you can read a thread you're in.
4. **Small support tickets for pilots and passengers** (`mobility.support_tickets`). The passenger design has a Support screen, and the existing tickets are org-only.
5. **Codes and quotes are locked away (found while building day 3).**
   - OTP hashes and parcel tracking tokens live in `mobility.trip_secrets`, which signed-in users can't read at all. A 4-digit code's hash in a readable row could be cracked in seconds.
   - Prices come from `mobility.fare_quotes`, which only the portal server writes after asking Ola Maps. A caller can't set their own fare by calling the database directly.
6. **Two high-volume calls go straight to the database**: the pilot's location ping and chat read receipts. They're database functions that check the caller. Sending every ping through Vercel would cost money and add delay.

## 3. Identity and roles

```
auth.users (Supabase login: Google on Android, Apple or Google on iOS, or email + password for org staff)
   │
   ├── public.users          (org profile, unchanged) ──► role "organization"
   ├── public.platform_admins                          ──► role "super_admin"
   └── mobility.accounts     (pilot / passenger profile)
          └── mobility.account_roles  (pilot, passenger: status each)
```

- `GET /me` returns every role the login has, so the app's role switcher can show them.
- An org driver can add Pilot or Passenger with the same login. Their org data is not touched.
- A suspended mobility role does not affect the org role, and the other way round.

## 4. Setup (day 3, one migration each, with approval)

1. `create extension postgis with schema extensions;` plus `pg_cron`. `pg_net` comes on day 9 with the dispatch job.
2. `create schema mobility;`
   - Revoke everything from `anon` and `public`.
   - Grant `usage` to `authenticated` and `service_role`.
3. Tables, enums, indexes, RLS, then functions (the rest of this document).
4. **Project settings** (not SQL; also needs approval, on day 4 when the API needs it):
   - add `mobility` to the Data API's exposed schemas.
5. Realtime triggers and policies (section 9) come with the apps that use them (days 9 to 11).
6. Storage buckets (day 4 and 6), both private, used only through signed URLs from the portal:
   - `mobility-documents`: pilot documents;
   - `mobility-media`: parcel photos and chat voice notes.

## 5. Tables

`id` columns are `bigint generated always as identity` unless stated. Every table has `created_at timestamptz default now()`. Points are `geography(Point, 4326)`.

### Accounts

**`mobility.accounts`**: one per pilot or passenger login.

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | = `auth.users.id` |
| `name` | text not null | From Apple/Google, editable |
| `email` | text | From Apple/Google (may be a private relay address) |
| `mobile` | text not null | +91, 10 digits, checked by format |
| `city_id` | smallint → `cities` | Home city |
| `emergency_name`, `emergency_phone` | text | Asked at onboarding |
| `photo_path` | text | Storage path |
| `status` | `account_status` | `active`, `suspended`, `deleted` |
| `updated_at` | timestamptz | |

**`mobility.account_roles`**: PK (`account_id`, `role`).

| Column | Type | Notes |
|---|---|---|
| `account_id` | uuid → `accounts` | |
| `role` | `mobility_role` | `pilot`, `passenger` |
| `status` | `role_status` | `pending`, `active`, `suspended`. Passenger starts `active`; pilot starts `pending` until approved |
| `suspended_reason` | text | Set by Super Admin |

**`mobility.saved_places`**
- Columns: `id`, `account_id`, `label` (`home`, `work`, `other`), `name`, `address`, `point`.
- At most 10 per account.

### Cities and rules

**`mobility.cities`**
- Columns: `id` smallint, `name`, `state`, `timezone` (default `Asia/Kolkata`), `center` point, `service_area` `geography(Polygon)`, `active`.
- One active city at launch.

**`mobility.fare_rules`**: one active row per (`city_id`, `vehicle_type`, `service`).

| Column | Type | Notes |
|---|---|---|
| `city_id`, `vehicle_type`, `service` | | `vehicle_type`: `bike`, `auto`, `car`. `service`: `ride`, `parcel`, `shared` |
| `base_paise`, `per_km_paise`, `per_min_paise`, `minimum_paise` | int | Quick ride and parcel |
| `free_wait_min`, `wait_per_min_paise` | int | Waiting at pickup |
| `parcel_medium_paise`, `parcel_large_paise` | int | Size surcharge (small is free) |
| `parcel_max_kg` | numeric(5,2) | Per vehicle type |
| `shared_max_per_km_paise` | int | Cap on a shared seat price |
| `commission_pct` | numeric(5,2) | Platform share of the fare |
| `active` | bool | Editing creates a new row and deactivates the old one, so old trips keep their rule |

**`mobility.dispatch_settings`**: one row per city. The defaults are in section 8.

### Pilots

**`mobility.pilot_profiles`**: PK `account_id`.

| Column | Type | Notes |
|---|---|---|
| `verification` | `verification_status` | `draft`, `submitted`, `approved`, `rejected` |
| `rejection_reason`, `reviewed_by`, `reviewed_at` | | Set by Super Admin |
| `licence_number`, `licence_expiry` | text, date | |
| `quick_ride_enabled`, `parcels_enabled` | bool | Pilot's own switches |
| `active_vehicle_id` | → `pilot_vehicles` | |
| `city_id` | → `cities` | |

**`mobility.pilot_presence`**: PK `account_id`. Written by the location ping several times a minute, so it's kept apart from the profile.
- Columns: `state` (`offline`, `online`, `on_trip`), `point`, `heading`, `speed_kmh`, `accuracy_m`, `updated_at`.
- Index: GIST on `point` where `state = 'online'`.

**`mobility.pilot_vehicles`**
- Columns: `id`, `pilot_id`, `vehicle_type`, `make`, `model`, `colour`, `registration` (stored in capitals, unique), `seats` (bike 1, auto 3, car 4 by default), `parcel_capable`, `status` (`pending`, `approved`, `rejected`).

**`mobility.pilot_documents`**
- Columns: `id`, `pilot_id`, `vehicle_id` (null for personal documents), `kind` (`driving_licence`, `vehicle_rc`, `insurance`, `photo`), `storage_path`, `expires_on`, `status` (`pending`, `approved`, `rejected`), `review_note`, `reviewed_by`, `reviewed_at`.

### Shared (scheduled) rides

**`mobility.scheduled_rides`**

| Column | Type | Notes |
|---|---|---|
| `pilot_id`, `vehicle_id`, `city_id` | | |
| `from_name`, `from_point`, `to_name`, `to_point` | | GIST index on both points |
| `depart_at` | timestamptz | Index on it where `status = 'open'` |
| `eta_at`, `route_km`, `route_min`, `route_polyline` | | From Ola Maps (traffic-aware) when published |
| `seats_total`, `seats_booked` | smallint | `seats_booked` is changed only by functions. Check: `0 ≤ booked ≤ total` |
| `price_per_seat_paise` | int | Not above the cap (section 7) |
| `notes` | text | Up to 300 characters |
| `status` | `ride_status` | `open`, `started`, `completed`, `cancelled`. "Full" is read from the seats |
| `cancel_reason` | text | |

**`mobility.ride_bookings`**

| Column | Type | Notes |
|---|---|---|
| `ride_id`, `passenger_id` | | One active booking per passenger per ride |
| `seats` | smallint | 1 to 4 |
| `fare_paise` | int | `seats × price_per_seat_paise`, fixed when booked |
| `status` | `booking_status` | `confirmed`, `picked_up`, `completed`, `no_show`, `cancelled` |
| `cancelled_by` | `party` | `passenger`, `pilot`, `admin`, `system` |
| `otp_hash`, `otp_attempts`, `otp_resets` | | See section 6 |
| `picked_up_at`, `dropped_at`, `cancelled_at` | | |

### Quick rides and parcels

**`mobility.ride_requests`**: one row per quick ride or parcel.

| Column | Type | Notes |
|---|---|---|
| `kind` | `request_kind` | `ride`, `parcel` |
| `requester_id`, `city_id`, `vehicle_type` | | |
| `pickup_name`, `pickup_point`, `drop_name`, `drop_point` | | |
| `est_km`, `est_min`, `fare_paise`, `fare_rule_id` | | Upfront fare, fixed at request |
| `wait_paise` | int | Added at completion |
| `payment_method` | `pay_method` | `cash`, `upi_qr` |
| `status` | `request_status` | `searching`, `accepted`, `arrived_pickup`, `in_progress`, `arrived_drop`, `completed`, `cancelled`, `expired` |
| `pilot_id`, `vehicle_id` | | Set on accept |
| `search_radius_m`, `search_started_at` | | Matching state |
| `accepted_at`, `arrived_at`, `started_at`, `completed_at`, `cancelled_at` | | |
| `cancelled_by`, `cancel_reason` | | |
| `pickup_otp_hash`, `pickup_otp_attempts`, `drop_otp_hash`, `drop_otp_attempts`, `otp_resets` | | The drop code is for parcels only |

- A requester can have one open request at a time.
- A pilot can have one accepted request at a time.
- Both are enforced with partial unique indexes.

**`mobility.request_offers`**: which pilots were offered a request. Unique (`request_id`, `pilot_id`).
- Columns: `request_id`, `pilot_id`, `batch`, `distance_m`, `expires_at`, `status` (`pending`, `accepted`, `rejected`, `expired`, `withdrawn`), `responded_at`, `reject_reason`.

**`mobility.parcel_details`**: PK `request_id`.
- Columns: `receiver_name`, `receiver_phone`, `receiver_email`, `size` (`small`, `medium`, `large`), `weight_kg`, `contents`, `notes`, `pickup_photo_path`, `delivery_photo_path`, `tracking_token_hash`.

### Live position, payments, chat, support, audit

**`mobility.trip_positions`**: the pilot's track during an active trip, kept 30 days (a `pg_cron` job deletes older rows).
- Columns: `id`, `request_id` or `ride_id` (exactly one), `pilot_id`, `point`, `speed_kmh`, `heading`, `recorded_at`.

**`mobility.payments`**

| Column | Type | Notes |
|---|---|---|
| `request_id` or `booking_id` | | Exactly one |
| `payer_id`, `pilot_id` | | |
| `amount_paise`, `commission_paise` | int | |
| `method` | `pay_method` | `cash`, `upi_qr` (Razorpay later) |
| `status` | `payment_status` | `due`, `collected`, `disputed`, `refunded`, `waived` |
| `collected_at`, `collected_by` | | The pilot taps Collect |
| `note` | text | Admin notes on disputes and refunds |

**Chat**
- **`mobility.chat_threads`**: `kind` (`request`, `scheduled_ride`, `org_trip`), `ref_id`, `closed_at`. Unique (`kind`, `ref_id`). A shared ride has one group thread.
- **`mobility.chat_participants`**: PK (`thread_id`, `account_id`). Columns: `role` (`pilot`, `passenger`, `driver`, `sender`), `last_read_at`.
- **`mobility.trip_messages`**: `thread_id`, `sender_id`, `kind` (`text`, `quick_reply`, `location`, `voice`), `body` (≤ 1000 characters), `point`, `voice_path`, `voice_seconds`.
- Threads are created by the functions that accept, book or assign a trip. A thread becomes read-only 24 hours after the trip ends.
- Text that looks like a phone number is masked when sent.

**Support**
- **`mobility.support_tickets`**: `account_id`, `request_id` or `booking_id` (optional), `category`, `subject`, `status` (`open`, `answered`, `closed`).
- **`mobility.support_messages`**: `ticket_id`, `author_id`, `from_admin`, `body`.

**`mobility.audit_log`**: insert-only.
- Columns: `at`, `actor_id`, `actor_kind` (`account`, `admin`, `system`), `action`, `entity`, `entity_id`, `detail` jsonb.
- Records every status change, OTP check, payment change and admin action.

## 6. Access rules (RLS) per role

Roles:
- **Anon:** not signed in.
- **Passenger:** active passenger role.
- **Pilot:** active pilot role (pending pilots can only edit their own onboarding).
- **Party:** the passenger or pilot on that specific trip.
- **Admin:** a platform admin with aal2. In practice they go through the platform API, which uses the service role; the RLS rule for admins is a second line of defence.

`R` = read, `W` = write through a database function (no direct insert or update), `I/U/D` = direct insert, update or delete. A dash means no access.

| Table | Anon | Any signed-in | Passenger | Pilot | Party | Admin |
|---|---|---|---|---|---|---|
| `accounts` | – | own row R; `W` | | | the other party's name and photo (view) | R, W |
| `account_roles` | – | own R; `W` (add role) | | | | R, W |
| `saved_places` | – | own R, I/U/D | | | | R |
| `cities`, `fare_rules`, `dispatch_settings` | – | R (active rows) | | | | R, W |
| `pilot_profiles` | – | | | own R; `W` | public subset (view: name, photo, rating, vehicle) | R, W |
| `pilot_presence` | – | | | own `W` | the requester's assigned pilot: position only while the trip is active | R |
| `pilot_vehicles` | – | | | own R; `W` | type, make, model, colour, registration | R, W |
| `pilot_documents` | – | | | own R; `W` | – | R, W |
| `scheduled_rides` | – | R where `open` and in the future | `W` book | own R; `W` publish, start, cancel | R | R, W |
| `ride_bookings` | – | | own R; `W` book, cancel | bookings on own rides R; `W` pickup, no-show | R | R, W |
| `ride_requests` | – | | own R; `W` create, cancel | assigned R; offered R (pickup area, fare, kind); `W` accept, arrive, OTP, complete | R | R, W |
| `request_offers` | – | | – | own R; `W` accept, reject | | R |
| `parcel_details` | – | | own R; `W` | assigned pilot R | R | R |
| `trip_positions` | – | | | `W` (by ping) | R while the trip is active and 24 hours after | R |
| `payments` | – | | own R | own R; `W` collect | R | R, W |
| `chat_threads`, `chat_participants`, `trip_messages` | – | participants R; `W` send, read | | | | R |
| `support_tickets`, `support_messages` | – | own R; `W` | | | | R, W |
| `audit_log` | – | – | – | – | – | R |

How the rules are written:
- **Helper functions** (`security definer`, fixed `search_path`):
  - `mobility.has_role(role)`: the caller has that role and it's active.
  - `mobility.is_party(request_id | booking_id)`: the caller is on that trip.
  - `mobility.is_participant(thread_id)`: the caller is in that chat.
  - Admin checks reuse `public.is_platform_admin()`, and also require `auth.jwt()->>'aal' = 'aal2'`.
- **Writes:** `authenticated` gets no direct insert, update or delete except on `saved_places`. Every state change is a `security definer` function that checks `auth.uid()`, locks the row, checks the current state and writes `audit_log`.
- **Public subsets:** read through two filtered views, `mobility.account_public` (name, photo) and `mobility.vehicle_public` (type, make, model, colour, registration, seats). A row is visible only to people who share a trip with that person, or when the pilot has an open public ride. The other party never sees a phone number, email or document.

## 7. State diagrams

### Scheduled (shared) ride

```mermaid
stateDiagram-v2
  [*] --> open: pilot publishes
  open --> open: passenger books / cancels (seats change)
  open --> started: pilot starts (from 30 min before departure)
  open --> cancelled: pilot or admin cancels (bookings are cancelled and told)
  started --> completed: every booking is completed or no-show
  started --> cancelled: admin only
  completed --> [*]
  cancelled --> [*]
```

### Seat booking

```mermaid
stateDiagram-v2
  [*] --> confirmed: book_seats (atomic seat check)
  confirmed --> picked_up: pilot enters the passenger's code
  confirmed --> no_show: pilot, at least 10 min after start
  confirmed --> cancelled: passenger (until departure) or pilot
  picked_up --> completed: pilot drops off
  completed --> [*]
  no_show --> [*]
  cancelled --> [*]
```

### Quick ride request

```mermaid
stateDiagram-v2
  [*] --> searching: passenger requests (upfront fare)
  searching --> searching: batch of offers expires, radius widens
  searching --> accepted: first pilot accepts (atomic)
  searching --> expired: no pilot within the search time
  searching --> cancelled: passenger cancels
  accepted --> arrived_pickup: pilot within 150 m taps Arrived
  accepted --> cancelled: passenger or pilot cancels (reason kept)
  arrived_pickup --> in_progress: pilot enters the pickup code
  arrived_pickup --> cancelled: no-show after waiting, or either side cancels
  in_progress --> completed: pilot taps Complete, then Collect
  completed --> [*]
  expired --> [*]
  cancelled --> [*]
```

### Parcel

```mermaid
stateDiagram-v2
  [*] --> searching: sender requests (receiver, size, weight)
  searching --> accepted: pilot with parcels on accepts
  searching --> expired
  searching --> cancelled: sender cancels
  accepted --> arrived_pickup
  accepted --> cancelled
  arrived_pickup --> in_progress: sender's code + pickup photo
  in_progress --> arrived_drop: pilot near the drop point
  arrived_drop --> completed: receiver's code + delivery photo
  arrived_drop --> cancelled: receiver unreachable (support follows up)
  completed --> [*]
  expired --> [*]
  cancelled --> [*]
```

### Offer to a pilot

`pending` → `accepted` (wins) · `rejected` (pilot declines) · `expired` (20 s) · `withdrawn` (another pilot won, or the request was cancelled).

### Pilot

- **Verification:** `draft` → `submitted` → `approved` or `rejected`. After a rejection the pilot can fix the documents and submit again. Super Admin can suspend the role at any time.
- **Presence:** `offline` ⇄ `online` → `on_trip` (on accept) → `online` (on complete or cancel).
  - Only approved pilots with an approved vehicle can go online.
  - No ping for 30 s means the pilot isn't offered anything. No ping for 10 minutes sets them `offline`.

### Payment

`due` (made when the trip completes) → `collected` (the pilot taps Collect after cash or a UPI QR scan) → `disputed` → `refunded` or `waived` (Super Admin).

Super Admin changes (`admin_set_payment`, with a reason every time): `due` → `collected`, `waived` or `disputed`; `collected` → `refunded` or `disputed`; `disputed` → `collected`, `refunded` or `waived`. `refunded` and `waived` are final. Each change is in `mobility.audit_log` with the old status, new status and reason. When a payment becomes `collected` or `refunded`, the payer gets a push ("Payment received" / "Refund recorded", `type: "payment"`).

### OTP rules (all codes)
- 4 digits, stored as a bcrypt hash (`pgcrypto`).
- 5 wrong tries lock the code. The rider can get a new code up to 3 times (`POST …/otp`). After that, support must help.
- The new code is shown in the rider's app. For a parcel, the receiver sees the delivery code on their tracking link.

## 8. Fares and matching

### Fare formula (quick ride and parcel)

```
trip   = base + per_km × route_km + per_min × traffic_min
fare   = max(minimum, trip) + parcel size surcharge
fare   = rounded up to the next whole rupee
wait   = max(0, minutes waited at pickup − free_wait_min) × wait_per_min    (added when completed)
pilot  = fare + wait − commission_pct × (fare + wait)
```

- `route_km` and `traffic_min` come from Ola Maps directions when the passenger asks for a price. The fare shown is the fare charged; it doesn't change with the actual route.
- Commission is recorded as owed by the pilot, because cash and UPI go straight to them. Settling it is after the MVP.
- Taxes (GST) are not included until the legal review says how they apply.

**Starting values for Sanand to set** (editable in the root console):

| Vehicle | Base | Per km | Per min | Minimum | Free wait | Wait per min | Parcel max |
|---|---|---|---|---|---|---|---|
| Bike | ₹20 | ₹6 | ₹1.00 | ₹30 | 3 min | ₹1.00 | 10 kg |
| Auto | ₹30 | ₹12 | ₹1.50 | ₹40 | 3 min | ₹1.50 | 30 kg |
| Car | ₹50 | ₹16 | ₹2.00 | ₹80 | 3 min | ₹2.00 | 50 kg |

Parcel surcharge: small ₹0, medium ₹20, large ₹40. Commission: 10%.

**Example:** auto, 6.2 km, 18 min in traffic.
- ₹30 + 6.2 × ₹12 + 18 × ₹1.50 = ₹30 + ₹74.40 + ₹27 = ₹131.40, which rounds up to **₹132**.
- With 5 minutes waited, ₹3 is added: 2 minutes past the free 3, at ₹1.50.

### Shared seat price

```
cap        = shared_max_per_km × route_km        (default ₹3 per km)
suggested  = 80% of cap, rounded to the nearest ₹10
```

- The pilot can set any price from ₹10 up to the cap. The cap keeps shared rides to sharing costs, which matters for the legal review.
- Example: a 150 km trip has a cap of ₹450 and a suggested price of ₹360 per seat.

### Matching settings (per city, editable in the root console)

| Setting | Default | Meaning |
|---|---|---|
| `first_radius_m` | 3000 | First search circle around the pickup |
| `radius_step_m` | 1500 | Added to the circle after each batch with no taker |
| `max_radius_m` | 6000 | Search stops widening here |
| `batch_size` | 3 | Pilots offered at once (nearest first) |
| `offer_seconds` | 20 | Time a pilot has to accept |
| `search_seconds` | 120 | Then the request is `expired` and the passenger is told |
| `ping_online_s` / `ping_on_trip_s` | 10 / 5 | Location ping interval |
| `stale_after_s` | 30 | No ping for this long means no offers |
| `arrive_radius_m` | 150 | Arrived is allowed only this close to the point |
| `wait_no_show_min` | 5 | The pilot can mark a no-show after this wait |

**Who is offered a request.** Pilots who:
- are online, have pinged within `stale_after_s`, and are not on a trip;
- have an active pilot role, approved verification, and an approved vehicle of the requested type;
- have Quick Ride on (or Parcels on, plus a parcel-capable vehicle, for parcels);
- have no other pending offer and weren't already offered this request;
- are within the current radius (`ST_DWithin`).

They are sorted by distance (`ST_Distance`), nearest first.

**How the search runs.**
- On create, the API calls `mobility.dispatch_tick(request_id)`.
- A `pg_cron` job every 5 seconds calls the `mobility_dispatch` edge function (through `pg_net`). It:
  - expires old offers;
  - offers the next batch;
  - widens the radius;
  - expires requests past their search time.
- Each new offer is pushed by FCM and broadcast on Realtime.

## 9. Realtime

These are private broadcast channels. Database triggers send to them with `realtime.send`. A policy on `realtime.messages` allows a channel only to the people who may read the underlying row.

| Channel | Who joins | Events |
|---|---|---|
| `mobility:pilot:{account_id}` | That pilot | `offer` `{ request_id, status, expires_at }`: new (`pending`), `withdrawn` (someone else took it, or the passenger cancelled), `expired` |
| `mobility:request:{id}` | Requester and assigned pilot (not offered pilots) | `status` on every status change; `position` `{ lat, lng, heading, speed_kmh, updated_at }` when the pilot moves while active |
| `ride:{id}` | Pilot and booked passengers | Ride status, bookings, pilot position after start |
| `mobility:thread:{id}` | Chat participants | `message` `{ id, thread_id, kind, created_at }` on every new message (the app then fetches it) |

Joining needs `{ config: { private: true } }` and the user's token (`supabase.realtime.setAuth`). The `mobility_channels_listen` policy on `realtime.messages` allows reading only (`mobility.can_listen(topic)`); there is no insert policy, so clients can't send on these channels. Day 9 built and tested the first two, Day 11 the thread channel; `ride:` comes later.

The app also refreshes on push and when it opens, so a missed broadcast is not lost.

**Push (Day 9).** Triggers write to `mobility.push_outbox` (new offer → pilot; accepted, pilot arrived, no pilot found, cancelled → the other side). Offer pushes expire with the offer, others after 10 minutes. The `mobility-dispatch` cron runs every 5 s: `dispatch_tick()` (expire offers, next batch, expire searches), then `push_kick()`, which calls the `mobility-push` edge function through `pg_net` only when unsent rows exist. The function claims rows (`claim_pushes`, `skip locked`), sends FCM v1 (Android channels `mobility_offers` and `mobility_trips`; APNs priority 10 for offers) and records the result (`finish_pushes`: sent, the error, or `no_device`; dead tokens are deleted). The function URL and its shared secret live in Vault (`mobility_push_url`, `mobility_push_secret`); without them nothing is sent and dispatch still runs. Apps register tokens with `POST /push-token`.

## 10. API contract

**Base:** `/api/v1/mobility` on the ByPass portal.

**Auth on every request:**
- `x-api-key` (the app's portal API key, as today);
- `Authorization: Bearer <Supabase access token>`.

The server builds a Supabase client with that token, so RLS and `auth.uid()` apply. A new helper, `authenticateMobilityRequest`, does this. It does not require a `public.users` row, which is why it's separate from `authenticateRestRequest`.

**Responses:** `{ ok: true, data }` or `{ ok: false, error: { message, code } }`, the same as other routes.

**Error codes:**

| Code | Status | Meaning |
|---|---|---|
| `invalid_api_key` | 401 | Missing or wrong API key |
| `invalid_supabase_token` | 401 | Session missing or expired |
| `onboarding_required` | 403 | Mobility account not set up yet |
| `role_required` | 403 | Caller doesn't have the needed active role |
| `pilot_not_approved` | 403 | Pilot verification isn't approved |
| `not_found` | 404 | No such record, or the caller can't see it |
| `invalid_state` | 409 | Wrong status for this action |
| `seats_unavailable` | 409 | Not enough seats left |
| `already_taken` | 409 | Another pilot accepted first |
| `otp_incorrect` | 422 | Code is wrong; includes `attemptsLeft` |
| `otp_locked` | 423 | Too many wrong codes |
| `outside_service_area` | 422 | Point is outside the city's area |
| `rate_limited` | 429 | Too many requests |

**Conventions:**
- Field names are camelCase. Money is `…Paise`, an integer. Times are ISO 8601 in UTC. Points are `{ "lat": 23.03, "lng": 72.58 }`.
- `POST` routes that create something accept an `Idempotency-Key` header.

### Account

| Method and path | Who | Body | Returns |
|---|---|---|---|
| `GET /me` | Any signed-in | | `{ account, roles: [{ role, status }], orgRole?: { orgId, userType }, superAdmin: bool }` |
| `POST /onboarding` | Signed-in, no account yet | `{ name, mobile, cityId, emergencyName, emergencyPhone, roles: ["passenger"\|"pilot"] }` | `{ account, roles }` |
| `POST /roles` | Account | `{ role }` | `{ roles }` |
| `PATCH /profile` | Account | Any of `name`, `mobile`, `cityId`, `emergencyName`, `emergencyPhone`, `photoPath` | `{ account }` |
| `GET /cities` | Any signed-in | | `[{ id, name, center }]` |
| `GET` / `POST` / `DELETE /places` | Account | `{ label, name, address, point }` | Saved places |

### Pilot

| Method and path | Body | Returns / notes |
|---|---|---|
| `GET /pilot` | | The application: `verification`, `rejectionReason`, `canEdit`, licence, `vehicle`, `documents` (with `status`, `reviewNote`), `missing` |
| `POST /pilot/onboarding` | `{ licenceNumber, licenceExpiry, vehicle: { type, make, model, colour, registration, seats } }` | The application. Allowed in `draft` or `rejected` |
| `POST /pilot/documents/upload` | `{ kind, contentType }` (JPG, PNG or PDF) | `{ path, uploadUrl }`: a one-time signed upload to `mobility-documents/<account id>/…`, 10 MB max |
| `POST /pilot/documents` | `{ kind, path, expiresOn? }` | The application. Records an upload once the file is really there; RC and insurance attach to the active vehicle |
| `POST /pilot/submit` | | Moves `draft` or `rejected` → `submitted`. Refused with the list of what's missing |
| `PATCH /pilot/availability` | `{ online?, quickRide?, parcels? }` | `{ state, quickRide, parcels }`. Refused unless approved; going offline is refused during a trip |
| RPC `mobility.ping(lat, lng, heading, speed, accuracy)` | | Straight to Supabase (section 2). Fixes closer than 2 s apart are ignored. Also adds a `trip_positions` row while on a trip |
| `GET /pilot/offers` | | `{ offers: [{ requestId, kind, vehicleType, pickup, dropName, distanceM, estKm, estMin, farePaise, paymentMethod, expiresAt }] }` (backup for a missed push; no passenger name before accepting) |
| `POST /push-token` · `DELETE /push-token` | `{ token, platform: "android" \| "ios" }` | Saves or removes this device's FCM token (any signed-in user) |
| `GET /pilot/earnings?from&to` | | Totals and per-trip lines (fare, wait, commission) |

### Shared rides

Built on Day 7. A ride is a `Ride`: `id`, `status`, `from`/`to` (`{ name, lat, lng }`), `departAt`, `etaAt`, `routeKm`, `routeMin`, `seatsTotal`, `seatsBooked`, `seatsLeft`, `pricePerSeatPaise`, `notes`, `pilot` (`{ id, name }`), `vehicle` (type, make, model, colour, registration), `isMine`, `myBooking` (the caller's latest booking on it) and, for the pilot only, `bookings` (with each passenger's first name). Nobody's phone or email is ever returned.

| Method and path | Who | Body / query | Returns / notes |
|---|---|---|---|
| `POST /rides/quote` | Approved pilot | `{ from, to, departAt }` (points are `{ lat, lng, name }`, at least 1 km apart) | `{ quoteId, expiresAt, routeKm, routeMin, polyline, etaAt, capPaise, suggestedPaise, maxSeats }`. The route comes from Ola; the quote is stored by the server for 15 minutes. `409 not_priced` when the city has no shared fare rule for the pilot's vehicle |
| `POST /rides` | Approved pilot | `{ quoteId, departAt, seats, pricePerSeatPaise, notes? }` | `201` `Ride`. The route and cap come from the quote, never the app. `422 invalid_price` above the cap; `409 quote_expired` if expired or used |
| `GET /rides/search` | Signed-in | `?fromLat&fromLng&toLat&toLng&date=YYYY-MM-DD&seats` | `{ rides }`: open rides that day (city time) with both ends within 5 km and enough seats, soonest first. Your own rides are left out |
| `GET /rides/{id}` | Anyone who can see it | | `Ride` |
| `GET /rides/mine` | Pilot | | `{ rides }`: open and started first, then the last 30 days |
| `POST /rides/{id}/book` | Passenger | `{ seats (1–4), paymentMethod: cash\|upi_qr }` | `201 { bookingId, otp, ride }`. The 4-digit code is shown only here; the app keeps it. `409 seats_unavailable`, `409 already_booked` |
| `POST /rides/{id}/start` | Pilot | | `Ride`. From 30 minutes before departure, with at least one booking |
| `POST /rides/{id}/cancel` | Pilot | `{ reason }` | `Ride`. Cancels every booking; passengers are emailed |
| `GET /bookings/mine` | Passenger | | `{ rides }` with `myBooking`, active first |
| `POST /bookings/{id}/pickup` | Pilot, ride started | `{ otp }` | `Ride`. `422 otp_incorrect` with `attemptsLeft`; `423 otp_locked` |
| `POST /bookings/{id}/drop` | Pilot | | `Ride`. Creates the payment record (cash or UPI, collected by the pilot); the ride completes when nobody is left |
| `POST /bookings/{id}/no-show` | Pilot | | `Ride`. From 10 minutes after the start |
| `POST /bookings/{id}/cancel` | Passenger (until departure) or pilot (with a reason) | `{ reason? }` | `Ride`. The other side is emailed |
| `POST /bookings/{id}/otp` | Passenger | | `{ otp }`: a new code, at most 3 times (`429 too_many_codes`) |
| `GET /places/search` | Signed-in | `?q&lat&lng` | `{ places: [{ name, address, lat, lng }] }` (Ola, biased near the point) |
| `GET /places/reverse` | Signed-in | `?lat&lng` | `{ place }` |
| View `mobility.pilot_position` | Passenger on a started ride | Straight to Supabase | The pilot's live `lat`, `lng`, `heading`, `speedKmh` while the passenger has an active booking (RLS `can_track_pilot`) |

**Emails** (sent after the response, never block it, skipped when SMTP isn't set): seat booked → passenger and pilot; booking cancelled → the other side; ride cancelled → each passenger. No pickup code and no contact details in any email.

**Migration** `20261227000100_mobility_ride_search`: `mobility.search_rides(...)` (security invoker, so RLS applies) and the views `ride_coords` and `pilot_position` (PostgREST returns geography as binary, so these give plain `lat`/`lng`).

### Quick ride and parcel

| Method and path | Who | Body | Returns / notes |
|---|---|---|---|
| `POST /estimate` | Passenger | `{ pickup: { lat, lng, name }, drop: { lat, lng, name }, kind?: "ride" \| "parcel", parcel?: { size: "small" \| "medium" \| "large", weightKg } }` | `{ kind, quoteId, expiresAt, routeKm, routeMin, polyline, options: [{ vehicleType, farePaise, pilotsNearby, etaPickupMin }] }`. The quote is valid for 5 min. `409 not_priced` when the city has no fares. Parcels use the city's `parcel` fares plus the size surcharge, count only pilots who take parcels, and `422 too_heavy` above the rule's `parcel_max_kg` |
| `POST /requests` | Passenger | `{ quoteId, vehicleType, paymentMethod: "cash" \| "upi_qr", parcel?: { receiverName, receiverPhone, receiverEmail?, contents, notes? } }` (names, size and weight come from the quote) | `201 { request, pickupOtp, offered, dropOtp?, trackUrl? }`: the first batch is offered at once. A parcel quote needs the receiver; `trackUrl` is `/track/parcel/{token}#code={dropOtp}` (the code after `#` never reaches a server). `409 request_open` if one is already open |
| `GET /requests/{id}` | Party | | Request, pilot and vehicle subset, pilot position if active, `parcel` (receiver, size, weight, contents, whether each photo exists) and, once completed, `payment` |
| `GET /requests/active` | Passenger or pilot | | `{ request }`: the caller's open request, or `null` |
| `POST /requests/{id}/accept` · `/reject` | Offered pilot | `{ reason? }` on reject | `409 already_taken` if another pilot won, `409 offer_expired` |
| `POST /requests/{id}/arrived` | Assigned pilot | | Checks the 150 m radius: `422 too_far` |
| `POST /requests/{id}/start` | Assigned pilot | `{ otp, photoPath? }` | `422 otp_incorrect` with `attemptsLeft`, `423 otp_locked`. Parcel needs the pickup photo |
| `POST /requests/{id}/arrived-drop` | Assigned pilot | | Parcel. Checks the 150 m radius: `422 too_far` |
| `POST /requests/{id}/complete` | Assigned pilot | `{ otp?, photoPath? }` | Parcel (after `/arrived-drop`) needs the receiver's code and the delivery photo: `422 photo_required`, `422 otp_incorrect` with `attemptsLeft`, `423 otp_locked` after 5 wrong codes until the sender gets a new one. Creates the payment as `due` |
| `POST /requests/{id}/cancel` | Party | `{ reason? }` | Passenger: no reason, not once on board. Pilot: `422 reason_required` |
| `POST /requests/{id}/otp` | Requester | | New pickup code (or delivery code for the receiver link) |
| `POST /requests/{id}/media` | Assigned pilot | `{ kind: "pickup_photo" \| "delivery_photo", contentType: "image/jpeg" \| "image/png" }` | `{ path, uploadUrl }`: a one-time upload to the private `mobility-trips` bucket (10 MB). Pickup photo at the pickup, delivery photo on the way or at the drop. The path then goes with `/start` or `/complete` |
| `GET /requests/{id}/media?kind=` | Sender or pilot | | `{ url }`: a 10-minute link to the photo |
| `GET /track/{token}` | Anyone with the link | | Parcel status, first names, size, pilot and vehicle, pilot position while active. No phone numbers. Links end 24 h after the delivery. Rate-limited per IP (30 a minute, 600 an hour). The receiver's page is `/track/parcel/{token}`; it shows the delivery code from the `#` part of the link |

### Payments

| Method and path | Who | Body | Returns |
|---|---|---|---|
| `GET /payments?as=payer\|pilot&before=&limit=` | Passenger or pilot | | `{ payments: [receipt], nextBefore }`, newest first (20 a page). A receipt: `{ id, receiptNo ("BP-000042"), role, kind, requestId, bookingId, rideId, amountPaise, commissionPaise, netPaise, method, status, note, createdAt, collectedAt, from, to, tripAt, pilotName, payerName, vehicle }`. Commission and net are for the pilot only; the note only for refunded or waived |
| `GET /payments/{id}` | Payer or pilot | | One receipt |
| `GET /payments/{id}/qr` | Pilot, while due | | `{ sample: true, upiId, payeeName, amountPaise, uri }`: a `upi://pay` link the app draws as a QR. A sample account (`sample-only@example`) until pilots add UPI IDs, so the app labels it "not a real account" |
| `POST /payments/{id}/collect` | Pilot, while due | `{ method: "cash" \| "upi_qr" }` | Receipt, `collected`; the payer gets a push |
| `GET /pilot/earnings?period=today\|week\|month` | Pilot | | `{ today, week, month }` (or the one period): `{ from, to, trips, grossPaise, commissionPaise, netPaise, cashPaise, upiPaise, dueCount, duePaise, refundedPaise }`, India time, by when the fare was collected |

### Chat

| Method and path | Who | Body | Returns / notes |
|---|---|---|---|
| `GET /requests/{id}/chat?after=` · `GET /rides/{id}/chat?after=` | Participant | | `{ threadId, open, closedAt, participants: [{ name, role, me }], messages: [{ id, mine, senderName, kind, body, lat, lng, createdAt }] }`: messages after `after`, oldest first, up to 200; marks them read. `404` until the thread exists (a pilot accepts or a seat is booked) or for anyone not in it |
| `POST /requests/{id}/chat` · `POST /rides/{id}/chat` | Participant | `{ kind?: "text" \| "quick_reply" \| "location", body?, lat?, lng? }` | `201 { message }`. Quick replies must be one of the six fixed ones. Phone numbers in a message are masked. A push goes to the others (`type: "message"`). `409 chat_closed` from 24 h after the trip |

Voice notes (`kind: "voice"`) are in the schema but not in the apps yet. Org trips (the office drivers' app) aren't chat participants yet: their passengers don't have accounts, so this needs a decision on how they join (see Day 11 in the plan).

### Support

`GET /support/tickets` · `POST /support/tickets` `{ category, subject, body, requestId?, bookingId? }` · `GET /support/tickets/{id}` · `POST /support/tickets/{id}/messages` `{ body }`

### Super Admin (root console): `/api/v1/platform/mobility/*`

These use the existing platform auth: API key, session, `platform_admins` and aal2.

| Area | Routes |
|---|---|
| Pilot reviews | `GET /pilots?verification=submitted` · `GET /pilots/{id}` (with signed document URLs) · `POST /pilots/{id}/approve` · `POST /pilots/{id}/reject` `{ reason }` · `POST /documents/{id}/review` `{ status, note }` |
| Accounts | `GET /accounts?role&status&q` · `POST /accounts/{id}/suspend` `{ role?, reason }` · `POST /accounts/{id}/restore` |
| Fares and matching | `GET /fare-rules` · `POST /fare-rules` (new version) · `GET` / `PATCH /dispatch-settings/{cityId}` · `GET` / `POST` / `PATCH /cities` |
| Live | `GET /live` (open requests, started rides, online pilots with positions) · `GET /requests/{id}` · `POST /requests/{id}/cancel` `{ reason }` |
| Payments | `GET /payments?status&q&before` (q: receipt number, payer or pilot name or mobile) · `POST /payments/{id}` `{ status, note }` (refund, waive, dispute or mark collected, following the rules in section 7). Root console page: Payments |
| Support and chat | `GET /support/tickets` · `POST /support/tickets/{id}/messages` · `GET /threads/{id}/messages` (read-only, for disputes) |
| Audit | `GET /audit?entity&entityId` |

## 11. Day 3 migration order

Each migration has a matching rollback in `ByPass-Backend/database/rollbacks/`. It's rehearsed in a transaction, applied only with approval, then verified.

1. Extensions (`postgis`, `pg_cron`, `pg_net`) and the `mobility` schema with grants.
2. Enums, cities, fare rules, dispatch settings (with the starting values above, inactive until Sanand confirms).
3. Accounts, roles, saved places, pilot tables, RLS and helper functions.
4. Rides, bookings, requests, offers, parcels, positions, payments, RLS.
5. Chat, support, audit, RLS.
6. State-change functions, the `pg_cron` jobs, and the realtime triggers and policies.
7. Storage buckets and their policies.
8. Tests: an RLS test per role (in `tests/e2e/supabase`, like the existing tenant-isolation test), plus a concurrency test for booking the last seat and for two pilots accepting at once.

## 12. Open questions for Sanand

1. The refinements in section 2: roles in `mobility`, paise, chat threads, mobility support tickets, direct location ping.
2. The starting fares, the 10% commission, and the ₹3 per km cap on shared seats.
3. **Calling.** Masked calling is after the MVP. Until then, should the Call button on public rides:
   - be hidden (chat only), or
   - open the phone dialer, which shows the other person's number?
4. **Parcels the receiver can't accept:** in the MVP the trip is cancelled and support follows up. Is a return-to-sender flow needed at launch?
5. The launch city and its service area.
