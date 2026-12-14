# Urbroute Dispatch Portal — API & Mobile Integration Reference

Complete technical documentation for all HTTP endpoints exposed by the Urbroute Dispatch Portal (`Next.js App Router`) and its Supabase Edge Function integrations, designed for **iOS / Android / Flutter mobile apps** and external dispatch clients.

---

## 1. Base URLs & Authentication

| Surface | Base Path | Auth Model | Intended Consumers |
| :--- | :--- | :--- | :--- |
| **External Mobile / Partner REST API** | `/api/v1/*` | **REST API Key** (`x-api-key`) **+** **Supabase User JWT** (`Authorization: Bearer <token>`) | Flutter Driver/Admin mobile apps, automated dispatch integrations |
| **Internal Web Portal Maps Proxy** | `/api/maps/*` | Supabase SSR Cookie Session | Next.js web portal (`OlaMap`, `OlaAddressPicker`) |
| **Supabase Edge Functions** | `<SUPABASE_URL>/functions/v1/*` | Supabase `Authorization: Bearer <anon_or_user_jwt>` | User provisioning (`create_user`) and trip push/SMS alerts (`trips_notifications`) |

### Required Headers for `/api/v1/*`

Every authenticated `/api/v1/*` request requires **two credentials** so both the calling app and the signed-in user's Supabase Row-Level Security (RLS) session are verified:

```http
x-api-key: <PORTAL_REST_API_KEY>
Authorization: Bearer <SUPABASE_ACCESS_TOKEN>
Content-Type: application/json
```

**Alternative header variants supported:**
- **API key**: `x-api-key: <key>` **or** `Authorization: ApiKey <key>` (matched constant-time against comma-separated keys in `PORTAL_REST_API_KEYS`, `REST_API_KEY`, or `API_SECRET_KEY`).
- **Supabase JWT**: `Authorization: Bearer <session.access_token>` **or** `x-supabase-token: <session.access_token>` / `x-supabase-access-token: <session.access_token>`.
- Note: `/api/v1/health` only requires `x-api-key` (no user session token needed).

### How Mobile Apps Obtain `<SUPABASE_ACCESS_TOKEN>`

1. Sign in via Supabase Auth (`supabase.auth.signInWithPassword({ email, password })`) in your mobile SDK.
2. Read `session.access_token`.
3. Forward it in `Authorization: Bearer <access_token>` along with `x-api-key` on every `/api/v1/*` call.
4. Refresh via Supabase Auth whenever the JWT nears expiry; all database queries execute with the user's own Supabase JWT so PostgreSQL RLS and `org_id` tenant scoping enforce strict isolation.

### Verifying Accuracy Against Live Endpoints

- **In the portal UI (`/api-docs`)**: Open any endpoint and switch to the **Try Live** tab, enter your `x-api-key` and Bearer JWT (or click **Use Current Login JWT**), and send a real request. The response viewer highlights whether the returned `data` keys match the documented sample.
- **Via CLI (`npm run verify:api`)**: Validates that every documented endpoint resolves to a real `route.ts` handler, validates all JSON samples, and when your local server is running (`--live`), tests `GET /api/v1/*` against the documented response keys.

---

## 2. Standard Response & Error Format

### Success Envelope (`200 OK` / `201 Created`)

```json
{
  "ok": true,
  "data": { ... }
}
```

### Error Envelope (`4xx` / `5xx`)

```json
{
  "ok": false,
  "error": {
    "message": "Missing or invalid API key.",
    "code": "invalid_api_key"
  }
}
```

| HTTP Status | Typical `error.code` Values | Meaning |
| :--- | :--- | :--- |
| `400` | `invalid_request`, `invalid_json`, `invalid_payload` | Missing/malformed query parameter or JSON body |
| `401` | `invalid_api_key`, `missing_supabase_token`, `invalid_supabase_token` | Invalid/missing API key or expired Supabase access token |
| `403` | `forbidden`, `user_inactive`, `no_organization`, `desktop_missing` | Valid user lacks permission, belongs to no org, or does not own the trip/driver record |
| `404` | `not_found` | Record not found in the user's organization |
| `502` | `ola_maps_error` | Upstream Ola Maps API returned an error |
| `503` | `api_keys_unconfigured`, `ola_maps_unconfigured` | Required server environment variable is missing |

CORS preflight (`OPTIONS`) returns `204 No Content` with `Access-Control-Allow-Origin: *` and allows `GET, POST, PATCH, DELETE, OPTIONS`.

---

## 3. External REST Endpoints (`/api/v1/*`)

### 3.1 Health Check

- **`GET /api/v1/health`**
- **Auth**: `x-api-key` only (no Supabase user JWT required)

**Example Request**
```bash
curl -sS https://your-portal-domain.com/api/v1/health \
  -H "x-api-key: <PORTAL_REST_API_KEY>"
```

**Sample Response (`200 OK`)**
```json
{
  "ok": true,
  "data": {
    "service": "urbanroutes-portal-api",
    "version": "v1",
    "timestamp": "2026-12-10T14:05:12.411Z",
    "olaMapsConfigured": true
  }
}
```

---

### 3.2 Authenticated User, Org & Role Profile

- **`GET /api/v1/me`**
- **Auth**: `x-api-key` + `Authorization: Bearer <token>`
- Returns the authenticated user's ID, role (`userType`), `driverId` (if user is a driver), organization details, and desktop permissions.

**Sample Response (`200 OK`)**
```json
{
  "ok": true,
  "data": {
    "user": {
      "id": 42,
      "authUserId": "8f29c810-...",
      "name": "Alex Rivera",
      "email": "alex@fleet.com",
      "userType": "driver",
      "driverId": 19,
      "permissions": {
        "fullDispatch": false,
        "fullDriver": false,
        "fullVehicle": false,
        "fullPassenger": false
      },
      "canDispatch": false
    },
    "org": {
      "id": 3,
      "name": "Metro NEMT",
      "address": { "city": "Columbus", "state": "OH" },
      "logo_url": "https://..."
    }
  }
}
```

---

### 3.3 Trips

#### List Trips
- **`GET /api/v1/trips`**
- **Query Params**:
  - `from` (`YYYY-MM-DD`, optional) — filter `trip_date >= from`
  - `to` (`YYYY-MM-DD`, optional) — filter `trip_date <= to`
  - `status` (`pending | started | pickedUp | dropping | droppedOff | completed | cancelled`, optional)
  - `driverId` (`number`, optional; defaults to the authenticated driver's `driverId` when `userType === "driver"`)
  - `unassigned` (`1 | true`, optional) — filter `driver_id IS NULL` (staff only; drivers always receive just their own trips, the open pool for drivers is `/declined-trips`)
  - `limit` (`1..200`, default `50`)
  - `offset` (`>= 0`, default `0`)

**Sample Response (`200 OK`)**
```json
{
  "ok": true,
  "data": {
    "items": [
      {
        "id": 1042,
        "trip_number": "UR-839210",
        "trip_date": "2026-12-10",
        "trip_time_only": "09:30:00",
        "appointment_date": "2026-12-10",
        "appointment_time_only": "10:00:00",
        "return_trip_date": null,
        "return_trip_time_only": null,
        "return_appointment_date": null,
        "return_appointment_time_only": null,
        "trip_status": "pending",
        "trip_type": "one",
        "trip_way": "appt",
        "space_type": "wch",
        "wheel_chair": true,
        "passenger_id": 88,
        "driver_id": 19,
        "funding_source": 4,
        "pick_up_address": { "street": "120 Oak St", "city": "Columbus", "state": "OH", "zipcode": "43215" },
        "drop_off_address": { "street": "450 Medical Pkwy", "city": "Columbus", "state": "OH", "zipcode": "43210" },
        "pickup_latlong": "39.9612,-82.9988",
        "drop_latlong": "39.9945,-83.0182",
        "mileage": { "pickup": { "miles": 4.2, "miles_covered": 0, "customer_miles": 4.2 } },
        "actual_time": null,
        "pickup_comment": "Ring bell at side door",
        "drop_off_comment": "Dialysis suite B",
        "pick_up_otp": "4812",
        "return_pick_up_otp": null,
        "created_at": "2026-12-10T07:12:00.000Z"
      }
    ],
    "limit": 50,
    "offset": 0,
    "total": 1
  }
}
```

#### Create Trip (Book One-Way or Round-Trip)
- **`POST /api/v1/trips`**
- **Role**: Dispatchers & Admins (`canDispatch === true`)
- **Request Body** (supports round-trip return schedule, comments, coordinates, and billing):
```json
{
  "passengerId": 88,
  "driverId": 19,
  "fundingSourceId": 4,
  "tripDate": "2026-12-11",
  "tripTime": "08:45:00",
  "appointmentDate": "2026-12-11",
  "appointmentTime": "09:15:00",
  "returnTripDate": "2026-12-11",
  "returnTripTime": "11:30:00",
  "returnAppointmentDate": "2026-12-11",
  "returnAppointmentTime": "12:00:00",
  "tripType": "round",
  "tripWay": "appt",
  "spaceType": "wch",
  "wheelChair": true,
  "extraPassengers": [{ "name": "Caregiver", "relation": "Escort" }],
  "authorization": "AUTH-2026-884",
  "chargesPerMile": "2.85",
  "fixedCharges": "25.00",
  "pickUpAddress": { "street": "120 Oak St", "city": "Columbus", "state": "OH", "zipcode": "43215" },
  "dropOffAddress": { "street": "450 Medical Pkwy", "city": "Columbus", "state": "OH", "zipcode": "43210" },
  "pickupLatlong": "39.9612,-82.9988",
  "dropLatlong": "39.9945,-83.0182",
  "pickupComment": "Side entrance",
  "dropoffComment": "Main lobby",
  "returnPickupComment": "Dialysis exit B",
  "returnDropoffComment": "Front ramp"
}
```
- **Sample Response (`201 Created`)**: `{ "ok": true, "data": { "id": 1043, "trip_number": "UR-...", "pick_up_otp": "4812", ... } }`

#### Get Single Trip
- **`GET /api/v1/trips/:id`**
- **Role**: Org users (drivers restricted to trips where `driver_id === driverId` or unassigned `driver_id === null`).
- **Sample Response (`200 OK`)**: `{ "ok": true, "data": { ...tripRow } }`

#### Update Trip (Time, Date, Locations, Billing, Driver Reassignment, or Status Progression)
- **`PATCH /api/v1/trips/:id`**
- **Role**:
  - Dispatchers/Admins: may update `driverId`, `fundingSourceId`, `tripStatus`, `tripType`, `tripWay` (`appt | ret | custom`), `spaceType`, `wheelChair`, `tripDate`, `tripTime`, `appointmentDate`, `appointmentTime`, `returnTripDate`, `returnTripTime`, `returnAppointmentDate`, `returnAppointmentTime`, `pickUpAddress`, `dropOffAddress`, `pickupLatlong`, `dropLatlong`, `locationVerifiedByUser`, `apptCompleted`, `pickupComment`, `dropoffComment`, `returnPickupComment`, `returnDropoffComment`, `extraPassengers`, `authorization`, `chargesPerMile`, `fixedCharges`, `actualTime`, `mileage`.
  - Drivers (`userType === "driver"`): may update `tripStatus`, `apptCompleted`, `locationVerifiedByUser`, `actualTime`, `mileage`, `pickupComment`, `dropoffComment`, `returnPickupComment`, `returnDropoffComment` on **their own assigned trips** (`driver_id === driverId`).
- **Request Body**:
```json
{
  "tripStatus": "pickedUp",
  "tripTime": "09:15:00",
  "pickUpAddress": { "street": "122 Oak St", "city": "Columbus", "state": "OH", "zipcode": "43215" },
  "pickupLatlong": "39.9615,-82.9990",
  "actualTime": {
    "pickup": { "pickup": "2026-12-10T09:32:10.000Z" }
  }
}
```
- **Sample Response (`200 OK`)**: `{ "ok": true, "data": { "id": 1042, "trip_status": "pickedUp", ... } }`

#### Assign, Reassign, or Unassign Driver
- **`POST /api/v1/trips/:id/assign`**
- **Role**: Dispatchers & Admins (`canDispatch === true`)
- **Behavior**: Assigns `driverId` (or unassigns when `driverId: null`), ensures `pick_up_otp` / `return_pick_up_otp`, and optionally sends push/SMS via `sendTripNotification` when `notifyDriver: true`.
- **Request Body**:
```json
{
  "driverId": 24,
  "notifyDriver": true
}
```
- **Sample Response (`200 OK`)**: `{ "ok": true, "data": { "trip": { "id": 1042, "driver_id": 24, "trip_status": "pending", "pick_up_otp": "4812", ... }, "notificationSent": true } }`

#### Cancel Trip or Release to Declined Pool
- **`POST /api/v1/trips/:id/cancel`**
- **Role**: Dispatchers/Admins (any org trip) or Assigned Driver (`driver_id === driverId`).
- **Behavior**:
  - `releaseToPool: true` (default when a driver cancels): unassigns `driver_id = null` and logs a row in `trips_cancelled_by_users` (`is_resolved: false`) so another driver can pick it up from the pool.
  - Push alerts (server-side, after the response): passenger always; desktop users when a driver cancels; the previous driver when dispatch cancels; a "Trip Available" broadcast to drivers when released to the pool.
- `releaseToPool: false`: sets `trip_status = "cancelled"`, and if assigned logs a resolved `trips_cancelled_by_users` row (`is_resolved: true`).
- **Request Body**: `{ "reason": "Driver vehicle flat tire", "releaseToPool": true }`
- **Sample Response (`200 OK`)**: `{ "ok": true, "data": { "trip": { "id": 1042, "driver_id": null, "trip_status": "pending", ... }, "releasedToPool": true, "declinedEntry": { "id": 57, "is_resolved": false, ... } } }`

#### Claim / Pick Up an Unassigned or Cancelled Trip
- **`POST /api/v1/trips/:id/claim`**
- **Role**: Authenticated Driver (claims for self) or Dispatcher (`{ "driverId": 24 }`).
- **Behavior**: Rejects if the trip is already `completed` (`400 invalid_state`) or assigned to another driver (`409 already_assigned`). Otherwise sets `driver_id`, sets `trip_status = "pending"`, generates missing `pick_up_otp`, and marks any open `trips_cancelled_by_users` rows as `is_resolved: true`. Push alerts (server-side): the trip passenger and desktop users, plus the driver when dispatch claims on their behalf.
- **Request Body** (`{}` optional for driver self-claim; dispatchers pass `driverId`): `{ "driverId": 24 }`
- **Sample Response (`200 OK`)**: `{ "ok": true, "data": { "trip": { "id": 1042, "driver_id": 24, "trip_status": "pending", "pick_up_otp": "4812", ... }, "claimedByDriverId": 24 } }`

---

### 3.3b Declined / Cancelled Trips Pool

#### List Declined & Cancelled Pool Trips
- **`GET /api/v1/declined-trips`**
- **Query Params**: `from` (`YYYY-MM-DD`), `to` (`YYYY-MM-DD`), `unresolved` (`1 | true`), `limit` (`1..200`, default `50`), `offset`.
- **Sample Response (`200 OK`)**: `{ "ok": true, "data": { "items": [{ "id": 57, "trip_id": 1042, "reason": "Vehicle issue", "is_resolved": false, "trip": { ... } }], "limit": 50, "offset": 0, "total": 1 } }`

#### Resolve Declined Pool Entry (Reassign or Final Cancel)
- **`POST /api/v1/declined-trips/:id/resolve`**
- **Role**: Dispatchers & Admins (`canDispatch === true`)
- **Request Body**: `{ "action": "assign", "driverId": 24 }` or `{ "action": "cancel" }`
- **Sample Response (`200 OK`)**: `{ "ok": true, "data": { "declinedEntry": { "id": 57, "trip_id": 1042, "is_resolved": true, "accepted_by": 24, ... }, "trip": { "id": 1042, "driver_id": 24, "trip_status": "pending", ... } } }`

---

### 3.4 Drivers

#### List Drivers
- **`GET /api/v1/drivers`**
- **Sample Response (`200 OK`)**
```json
{
  "ok": true,
  "data": {
    "items": [
      {
        "id": 19,
        "uuid": "5e12b...",
        "license_no": "OH-882910",
        "license_expiry_date": "2028-04-30",
        "on_break": false,
        "is_inactive": false,
        "last_event": "En route to pickup",
        "next_event": "Dropoff at 10:00",
        "last_location": "39.9641,-83.0011",
        "speed": 28.4,
        "user": { "id": 42, "uuid": "5e12b...", "name": "Alex Rivera", "email": "alex@fleet.com", "mobile": "+16145550192" },
        "vehicle": { "id": 7, "name": "Van 07", "license_plate": "OH-492X", "in_active": false }
      }
    ]
  }
}
```

#### Get Single Driver
- **`GET /api/v1/drivers/:id`**
- **Sample Response (`200 OK`)**: `{ "ok": true, "data": { "id": 19, ..., "user": { ... }, "vehicle": { ... } } }`

#### Update Driver Profile / Telemetry / Break Status
- **`PATCH /api/v1/drivers/:id`**
- **Role**:
  - Driver managers/Admins: all fields (`licenseNo`, `licenseClass`, `licenseIssueDate`, `licenseExpiryDate`, `emergencyContactName`, `emergencyContactNumber`, `dob`, `organDonor`, `bloodGroup`, `comment`, `clientCode`, `pullOutTime`, `pullInTime`, `onBreak`, `isInactive`, `lastLocation`, `speed`, `lastEvent`, `nextEvent`).
  - Driver updating own row (`ctx.driverId === id`): `onBreak`, `pullOutTime`, `pullInTime`, `lastLocation` (`{ lat, lon }` or `"lat,lon"`), `speed`, `lastEvent`, `nextEvent`.
- **Example Mobile Telemetry Update**:
```json
{
  "lastLocation": { "lat": 39.9652, "lon": -83.0024 },
  "speed": 31.2,
  "onBreak": false,
  "lastEvent": "En route"
}
```
- **Sample Response (`200 OK`)**: `{ "ok": true, "data": { "id": 19, "last_location": "39.9652,-83.0024", "speed": 31.2, ... } }`

#### Driver Pull-In / Pull-Out Shift Runs
- **`GET /api/v1/drivers/runs`** — Query params: `from`, `to`, `driverId` (drivers scoped to self), `limit` (`1..200`).
- **`POST /api/v1/drivers/runs`**
- **Role**: Driver (own shift) or Driver Manager/Dispatcher.
- **Request Body**: `{ "pullType": "pullOut", "odometerReading": "48210", "latLon": { "lat": 39.9612, "lon": -82.9988 } }`
- **Sample Response (`201 Created`)**: `{ "ok": true, "data": { "id": 312, "driver_id": 19, "pull_type": "pullOut", "odometer_reading": "48210" } }`

---

### 3.5 GPS Breadcrumbs (`Track Record`)

#### Read Trip Route & Breadcrumbs
- **`GET /api/v1/track-record/:tripId`**
- **Sample Response (`200 OK`)**
```json
{
  "ok": true,
  "data": {
    "trip": {
      "id": 1042,
      "driver_id": 19,
      "trip_number": "UR-839210",
      "trip_date": "2026-12-10",
      "trip_status": "pickedUp",
      "trip_type": "one",
      "pick_up_address": { ... },
      "drop_off_address": { ... },
      "pickup_latlong": "39.9612,-82.9988",
      "drop_latlong": "39.9945,-83.0182",
      "actual_time": { ... },
      "mileage": { ... }
    },
    "breadcrumbs": [
      { "id": 5101, "lat_lon": "39.9612,-82.9988", "created_at": "2026-12-10T09:30:05.000Z" },
      { "id": 5102, "lat_lon": "39.9630,-83.0002", "created_at": "2026-12-10T09:30:20.000Z" }
    ]
  }
}
```

#### Upload GPS Breadcrumb(s)
- **`POST /api/v1/track-record/:tripId`**
- **Role**: Assigned driver (`driver_id === ctx.driverId`) or dispatcher.
- **Request Body** (single point or batch up to `200` points):
```json
{
  "points": [
    { "lat": 39.9635, "lon": -83.0009 },
    { "lat": 39.9648, "lon": -83.0021 }
  ]
}
```
- **Sample Response (`201 Created`)**
```json
{
  "ok": true,
  "data": {
    "inserted": 2,
    "items": [
      { "id": 5103, "lat_lon": "39.9635,-83.0009", "created_at": "2026-12-10T09:31:00.000Z" },
      { "id": 5104, "lat_lon": "39.9648,-83.0021", "created_at": "2026-12-10T09:31:15.000Z" }
    ]
  }
}
```

---

### 3.6 Passengers, Vehicles, Contractor Sources, Earnings & Notifications

| Method & Path | Query / Body | Notes & Sample Response |
| :--- | :--- | :--- |
| **`GET /api/v1/passengers`** | `q` (search name/mobile/clientCode), `limit` (`1..200`), `offset` | `{ "ok": true, "data": { "items": [...], "limit": 50, "offset": 0, "total": 12 } }` |
| **`POST /api/v1/passengers`** | `{ "name", "mobile?", "email?", "clientCode?", "address?", "comment?", "isActive?" }` | Requires passenger management permission; rolls back `users` insert if `passengers` insert fails. Returns `201`. |
| **`GET /api/v1/passengers/:id`** | Path `id` | Returns merged `passengers` + `users` record (`name`, `mobile`, `email`, `address`). |
| **`PATCH /api/v1/passengers/:id`** | `{ "name?", "mobile?", "email?", "address?", "dob?", "clientCode?", "comment?", "isActive?" }` | Updates linked `users` + `passengers` rows (Passenger Manager or self). |
| **`GET /api/v1/vehicles`** | — | `{ "ok": true, "data": { "items": [{ "id": 7, "name": "Van 07", "license_plate": "OH-492X", ... }] } }` |
| **`POST /api/v1/vehicles`** | `{ "name", "make?", "model?", "color?", "year?", "licensePlate?", "vin?", "capacityType?", "driverId?", "isInactive?" }` | Creates org vehicle (`fullVehicle` or `canDispatch`). Returns `201`. |
| **`GET / PATCH /api/v1/vehicles/:id`** | Same optional fields as `POST /api/v1/vehicles` | Reads or updates fleet vehicle & driver assignment (`driverId`). |
| **`GET /api/v1/funding-sources`** | — | `{ "ok": true, "data": { "items": [{ "id": 4, "name": "Medicaid Broker", ... }] } }` |
| **`POST /api/v1/funding-sources`** | `{ "name", "orgName?", "contactPerson?", "contactNumber?", "email?", "comment?", "isActive?" }` | Creates contractor/payer source (`canDispatch`). Returns `201`. |
| **`GET / PATCH /api/v1/funding-sources/:id`** | Same optional fields as `POST /api/v1/funding-sources` | Reads or updates funding source. |
| **`GET /api/v1/driver-earnings`** | `from`, `to`, optional `driverId`, `limit`, `offset` | Returns `{ driverId, totals: { gross, net, paid, unpaid, currency }, items, disputes }`. |
| **`GET /api/v1/payment-profiles`** | — | Returns active `payment_profiles` rate cards for the organization. |
| **`GET / POST /api/v1/driver-earnings/settlements`** | `POST`: `{ scope, tripIds, requestedAmount, currency?, note?, snapshot? }` | Reads org `payment_settings` schedule + `early_settlement_requests`, or submits a new early settlement request. |
| **`POST /api/v1/driver-earnings/disputes`** | `{ "tripId", "reason", "reportedAmount", "reportedCurrency?", "details?" }` | Submits a driver payout dispute (`trip_payout_disputes`) for an assigned trip. Returns `201`. |
| **`POST /api/v1/notifications/trip`** | `{ "userId", "title", "message", "userType": "driver" \| "passenger" \| "desktop", "tripId?" }` | Sends a push via the `trips_notifications` edge function. **Dispatch**: any user in its org, or a role broadcast with `userId: 0` + `userType`. **Driver**: only the passenger of a trip assigned to that driver (`403` otherwise). Claim, cancel and reassign alerts are sent by the portal itself; clients must not send them. |
| **`PATCH /api/v1/me`** | `{ "fcmToken?", "signature?" }` | Updates the signed-in user's FCM token or PNG signature byte array. |
| **`GET / POST /api/v1/support/tickets`** | `POST`: `{ "category", "subject", "description", "tripId?", "passengerId?", "details?" }` | Lists or creates driver support tickets (`support_tickets`). |
| **`PATCH /api/v1/support/tickets/:id`** | `{ "status": "open" \| "answered" \| "replied" \| "closed" }` | Updates ticket status (drivers may set `replied` or `closed`). |
| **`GET / POST /api/v1/support/tickets/:id/messages`** | `POST`: `{ "body" }` | Lists or posts conversation messages on a support ticket. |
| **`GET / POST /api/v1/drivers/profile-requests`** | `POST`: `{ "field", "currentValue?", "requestedValue", "reason?" }` | Lists or submits driver profile change requests (`profile_change_requests`). |
| **`POST /api/v1/storage/signatures`** | `{ "path", "pngBase64" }` | Uploads a PNG signature image to the `signatures` storage bucket. |

---

### 3.7 Server-Side Ola Maps Endpoints (`/api/v1/maps/*`)

All Ola Maps API calls use the server's `OLA_MAPS_API_KEY` (or OAuth2 `OLA_MAPS_CLIENT_ID` + `OLA_MAPS_CLIENT_SECRET`), so mobile apps never embed Ola keys directly.

| Method & Path | Parameters / Body | Sample `data` Response |
| :--- | :--- | :--- |
| **`GET /api/v1/maps/geocode`** | `address` (min 2 chars), `language?` | `{ "results": [{ "placeId": "...", "formattedAddress": "...", "lat": 39.96, "lon": -82.99, "street": "...", "city": "...", "state": "OH", "zipcode": "..." }] }` |
| **`GET /api/v1/maps/reverse-geocode`** | `lat`, `lon` (or `lng`), `language?` | `{ "results": [{ "placeId": "...", "formattedAddress": "...", "lat": ..., "lon": ... }] }` |
| **`GET /api/v1/maps/autocomplete`** | `input`, optional `lat`, `lon`, `radius` (meters) | `{ "predictions": [{ "placeId": "...", "description": "...", "mainText": "...", "secondaryText": "..." }] }` |
| **`GET /api/v1/maps/directions`** | `originLat`, `originLon`, `destLat`, `destLon` | `{ "route": { "points": [{ "lat": ..., "lon": ... }], "distanceMeters": 6750, "distanceMiles": 4.19, "durationSeconds": 720, "durationMinutes": 12, "polyline": "..." } }` |
| **`POST /api/v1/maps/directions`** | `{ "origin": {lat, lon}, "destination": {lat, lon}, "waypoints"?: [...], "mode"?: "driving" \| "walking" \| "two-wheeler", "alternatives"?: boolean }` | Same `{ "route": ... }` payload |
| **`POST /api/v1/maps/distance-matrix`** | `{ "origins": [{lat, lon}], "destinations": [{lat, lon}], "basic"?: boolean }` (max 25 each) | `{ "matrix": { "rows": [[{ "distanceMeters": 6750, "distanceMiles": 4.19, "durationSeconds": 720, "durationMinutes": 12, "status": "OK" }]] } }` |

---

### 3.8 Passenger App (`/api/v1/passenger/*`)

For the rider app (non-emergency medical trips). Same headers as every other `/api/v1` route (`x-api-key` + the passenger's Supabase bearer token). **Passenger accounts are denied on every other route** (403 `forbidden`) except `GET/PATCH /me`, `GET/PATCH /passengers/:id` (self), and the `/maps/*` helpers for address search. Staff and drivers get 403 on these routes. A passenger only ever sees and changes their own trips; another passenger's trip is `404`.

| Endpoint | What it does |
|---|---|
| `GET /passenger/me` | Profile, saved places, client code, org. No admin-only notes. |
| `PATCH /passenger/me` | Name, address, saved places, drop-off phone, `fcmToken`. Unknown fields are rejected. |
| `GET /passenger/trips?scope=today\|upcoming\|active\|past\|all` | Own trips, with `permissions` and the driver card. Also `from`, `to`, `status`, `limit` (max 100), `offset`. |
| `POST /passenger/trips` | Book a trip. Created `pending` and unassigned; dispatch is notified. |
| `GET /passenger/trips/:id` | One trip, with pickup code and driver card. |
| `PATCH /passenger/trips/:id` | Change dates and times, pickup and drop-off addresses or pins, space type, escorts, notes. |
| `POST /passenger/trips/:id/cancel` | Cancel before pickup, with a reason. |
| `POST /passenger/trips/:id/verify-location` | Confirm the pickup and drop-off pins. Miles are computed on the server. |
| `POST /passenger/trips/:id/feedback` | Rate 0.5 to 5 after drop-off. |
| `GET /passenger/trips/:id/track` | Poll for the driver's live position while the trip is in progress. |
| `GET /passenger/notifications` | In-app inbox with unread count (`unread=1`, `limit`, `offset`). `501 inbox_not_enabled` until the migration is applied. |
| `POST /passenger/notifications/read` | Mark notifications read: `{ "ids": [..] }` or `{ "all": true }`. |

**Rules** (all enforced on the server; the app should read `permissions` on each trip instead of re-implementing them):

- **Booking:** the pickup must be at least `PASSENGER_BOOKING_MIN_LEAD_MINUTES` away (default 60) in the org time zone; the appointment cannot precede the pickup; a round trip needs a return pickup after the appointment; a second booking at the same pickup time is `409 duplicate_trip`; at most `PASSENGER_MAX_OPEN_TRIPS` (default 20) pending or started trips. Fields a passenger cannot set (driver, status, funding source, charges, authorization, passenger id) are rejected.
- **Changing:** schedule and address edits need status `pending` and close `PASSENGER_CHANGE_CUTOFF_MINUTES` (default 60) before the next pickup (`409 change_closed`). Notes and escorts stay editable until pickup. A moved address clears the old pins and the verified flag. One-way trips reject return fields; once the appointment leg of a round trip is done only the return leg can change. Changes notify dispatch and the assigned driver and are written to the trip history.
- **Cancelling:** allowed while `pending` or `started`; sets `cancelled_by_passenger` and `user_cancellation_reason`. Inside the change cut-off it still works and returns `lateCancellation: true`. Notifies the driver and dispatch.
- **Locations:** the passenger never sends miles. The server routes between the pins and stores `miles` and `customer_miles`, keeping the driver's `miles_covered`.
- **Tracking:** the driver's position is returned only while the trip is `started`, `pickedUp` or `dropping`.
- **Never returned to passengers:** `charges_per_mile`, `fixed_charges`, `authorization`, `caller`, `funding_source`, `driver_feedback`, signatures and route breadcrumbs.

`permissions` on every trip: `canVerifyLocation`, `canEditNotes`, `canEditSchedule`, `canCancel`, `canGiveFeedback`, `editableLegs` (`outbound` and or `return`) and `lateCancellation`.

**Database requirements.** These routes run under the passenger's own permissions (RLS). They need the backend migrations `20261213000100_passenger_trip_access` (passenger booking, limits on which trip columns a passenger can change, `current_org_time_zone()`) and `20261213000200_notifications_inbox` (the inbox table), plus the updated `trips_notifications` edge function that fills the inbox. Without the first, booking fails with a permission error and the org time zone falls back to `America/New_York`.

Optional environment variables: `PASSENGER_BOOKING_MIN_LEAD_MINUTES`, `PASSENGER_CHANGE_CUTOFF_MINUTES`, `PASSENGER_MAX_OPEN_TRIPS`, `PASSENGER_TIME_ZONE` (an IANA zone; set it if passengers cannot read `payment_settings`, where the org zone is stored).
## 4. Flutter / Dart Mobile Client Snippet

```dart
import 'dart:convert';
import 'package:http/http.dart' as http;
import 'package:supabase_flutter/supabase_flutter.dart';

class PortalApiClient {
  PortalApiClient({
    required this.baseUrl,
    required this.apiKey,
  });

  final String baseUrl; // e.g. https://dispatch.urbroute.com
  final String apiKey;  // matches PORTAL_REST_API_KEYS

  Map<String, String> _headers() {
    final token = Supabase.instance.client.auth.currentSession?.accessToken;
    if (token == null || token.isEmpty) {
      throw StateError('No active Supabase session');
    }
    return {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'Authorization': 'Bearer $token',
    };
  }

  Future<Map<String, dynamic>> getMyTrips({String? from, String? to}) async {
    final uri = Uri.parse('$baseUrl/api/v1/trips').replace(
      queryParameters: {
        if (from != null) 'from': from,
        if (to != null) 'to': to,
      },
    );
    final res = await http.get(uri, headers: _headers());
    final body = jsonDecode(res.body) as Map<String, dynamic>;
    if (res.statusCode >= 400 || body['ok'] != true) {
      throw Exception(body['error']?['message'] ?? 'API request failed');
    }
    return body['data'] as Map<String, dynamic>;
  }
}
```

---

## 5. Internal Web Map Proxy Routes (`/api/maps/*`)

Used by the Next.js web UI via browser cookies (unsuitable for mobile bearer clients; mobile apps should use `/api/v1/maps/*`):

- `GET /api/maps/style?theme=dark|light` — Fetches Ola Maps vector `style.json`, strips incompatible `3d_model_data` layer, and rewrites asset URLs through `/api/maps/tile` (falls back to Stadia/OSM if Ola fails).
- `GET /api/maps/tile?target=<encoded_ola_url>` — Proxies vector `.pbf` tiles, TileJSON manifests, sprites, and font glyphs server-side.
- `GET /api/maps/geocode?address=...`
- `GET /api/maps/reverse-geocode?lat=...&lng=...`
- `GET /api/maps/autocomplete?input=...`
- `GET /api/maps/directions?originLat=...&originLon=...&destLat=...&destLon=...` & `POST /api/maps/directions`

---

## 6. External Supabase Edge Functions

These edge functions are deployed inside your Supabase project (`https://mnwsrhrzakuklllphvzv.supabase.co/functions/v1/`) and invoked by portal server actions (note: their source code is managed in Supabase rather than this portal repository):

1. **`create_user`** (invoked via `supabase.functions.invoke("create_user", { body })` in `src/lib/actions/invite-user.ts`)
   - **Purpose**: Provisions Supabase Auth users alongside `users` + role tables (`desktop`, `drivers`, `passengers`) and sends invite/onboarding emails.
   - **Body**: `{ userData: {...}, driversTable?: {...}, passengersTable?: {...}, desktopTable?: {...} }`
   - **Expected Response**: `{ ok: true, id?: number, phone?: string }` (or `{ error: string }` on failure).
2. **`trips_notifications`** (`NOTIFICATION_URL` in `.env.local`, called in `src/lib/services/notifications.ts`)
   - **Method & Auth**: `POST` with `Authorization: Bearer <SUPABASE_ANON_KEY>`
   - **Body**:
     ```json
     {
       "userId": 42,
       "title": "Trip Assigned",
       "message": "Trip #UR-839210 assigned for 09:30 AM",
       "tripId": 1042,
       "userType": "driver",
       "orgId": 3
     }
     ```
   - **Success**: HTTP `200` (dispatches Firebase push / Twilio SMS notifications).
