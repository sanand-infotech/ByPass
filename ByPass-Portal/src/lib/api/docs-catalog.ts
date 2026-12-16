export type HttpMethod = "GET" | "POST" | "PATCH" | "EDGE"

export type ApiCategory =
  | "Auth & Profile"
  | "Trips & Dispatch"
  | "Declined Trips & Pool"
  | "Drivers & Telemetry"
  | "GPS Track Record"
  | "Passengers & Fleet"
  | "Earnings & Notifications"
  | "Ola Maps (REST v1)"
  | "Passenger App"
  | "Web Portal Maps Proxy"
  | "Admin Tools"
  | "Supabase Edge Functions"

export type ParamDoc = {
  name: string
  type: string
  required?: boolean
  description: string
  example?: string
}

export type HeaderDoc = {
  name: string
  required: boolean
  valuePlaceholder: string
  description: string
}

export type ApiEndpointDoc = {
  id: string
  method: HttpMethod
  path: string
  title: string
  category: ApiCategory
  access: string
  description: string
  headers: HeaderDoc[]
  pathParams?: ParamDoc[]
  queryParams?: ParamDoc[]
  bodyFields?: ParamDoc[]
  sampleRequestBody?: string
  sampleResponseStatus: number
  sampleResponse: string
  errors: Array<{ status: number; code: string; meaning: string }>
}

const DUAL_MOBILE_HEADERS: HeaderDoc[] = [
  {
    name: "x-api-key",
    required: true,
    valuePlaceholder: "<YOUR_PORTAL_REST_API_KEY>",
    description:
      "Server-verified REST API key (or pass Authorization: ApiKey <key>).",
  },
  {
    name: "Authorization",
    required: true,
    valuePlaceholder: "Bearer <SUPABASE_ACCESS_TOKEN>",
    description:
      "Supabase Auth JWT from session.access_token (or x-supabase-token).",
  },
]

const JSON_DUAL_MOBILE_HEADERS: HeaderDoc[] = [
  ...DUAL_MOBILE_HEADERS,
  {
    name: "Content-Type",
    required: true,
    valuePlaceholder: "application/json",
    description: "JSON payload media type.",
  },
]

const WEB_COOKIE_HEADERS: HeaderDoc[] = [
  {
    name: "Cookie",
    required: true,
    valuePlaceholder: "sb-<project>-auth-token=...",
    description: "Automatic browser Supabase SSR session cookie.",
  },
]

const PASSENGER_PERMISSIONS_SAMPLE = {
  canVerifyLocation: true,
  canEditNotes: true,
  canEditSchedule: true,
  canCancel: true,
  canGiveFeedback: false,
  editableLegs: ["outbound"],
  lateCancellation: false,
}

const PASSENGER_TRIP_SAMPLE = {
  id: 1042,
  trip_number: "BP-839210",
  trip_date: "2026-07-16",
  trip_time_only: "09:00:00",
  appointment_date: "2026-07-16",
  appointment_time_only: "10:00:00",
  trip_status: "pending",
  trip_type: "one",
  space_type: "amb",
  wheel_chair: false,
  pick_up_address: { street: "1 Main St", city: "Columbus", state: "OH", zipcode: "43004" },
  drop_off_address: { street: "9 Care Way", city: "Columbus", state: "OH", zipcode: "43004" },
  pickup_latlong: null,
  drop_latlong: null,
  location_verified_by_user: false,
  pick_up_otp: null,
  driverAssigned: false,
  driver: null,
  permissions: PASSENGER_PERMISSIONS_SAMPLE,
}

const PASSENGER_TRIP_ID_PARAM: ParamDoc[] = [
  { name: "id", type: "number", required: true, description: "Trip ID. Another passenger's trip returns 404." },
]
export const API_CATEGORIES: ApiCategory[] = [
  "Auth & Profile",
  "Trips & Dispatch",
  "Declined Trips & Pool",
  "Drivers & Telemetry",
  "GPS Track Record",
  "Passengers & Fleet",
  "Earnings & Notifications",
  "Ola Maps (REST v1)",
  "Passenger App",
  "Web Portal Maps Proxy",
  "Admin Tools",
  "Supabase Edge Functions",
]

export const API_ENDPOINTS: ApiEndpointDoc[] = [
  {
    id: "v1-health",
    method: "GET",
    path: "/api/v1/health",
    title: "Service Health & Readiness",
    category: "Auth & Profile",
    access: "API Key Only",
    description:
      "Verifies portal API availability, REST API key configuration, and whether server-side Ola Maps credentials are active.",
    headers: [
      {
        name: "x-api-key",
        required: true,
        valuePlaceholder: "<YOUR_PORTAL_REST_API_KEY>",
        description: "Validates REST API key without requiring a Supabase user session.",
      },
    ],
    sampleResponseStatus: 200,
    sampleResponse: JSON.stringify(
      {
        ok: true,
        data: {
          service: "bypass-portal-api",
          version: "v1",
          timestamp: "2026-12-10T14:05:12.411Z",
          olaMapsConfigured: true,
          notificationsConfigured: true,
          notificationsMode: "fcm",
          notificationsIssue: null,
          pushProjectId: "bypass-app",
        },
      },
      null,
      2
    ),
    errors: [
      { status: 401, code: "invalid_api_key", meaning: "Missing or invalid x-api-key header." },
      { status: 503, code: "api_keys_unconfigured", meaning: "PORTAL_REST_API_KEYS is not configured on the server." },
    ],
  },
  {
    id: "v1-me",
    method: "GET",
    path: "/api/v1/me",
    title: "Authenticated User & Org Profile",
    category: "Auth & Profile",
    access: "All Org Users",
    description:
      "Returns the signed-in user's profile, role, resolved driverId (when logged in as a driver), permissions, and organization record.",
    headers: DUAL_MOBILE_HEADERS,
    sampleResponseStatus: 200,
    sampleResponse: JSON.stringify(
      {
        ok: true,
        data: {
          user: {
            id: 42,
            authUserId: "8f29c810-0000-0000-0000-000000000000",
            name: "Alex Rivera",
            email: "alex@example.com",
            userType: "driver",
            driverId: 19,
            permissions: {
              fullDispatch: false,
              fullDriver: false,
              fullVehicle: false,
              fullPassenger: false,
            },
            canDispatch: false,
          },
          org: {
            id: 3,
            name: "Metro Transit Care",
            address: { city: "Columbus", state: "OH" },
            logo_url: "https://cdn.example.com/logo.png",
          },
        },
      },
      null,
      2
    ),
    errors: [
      { status: 401, code: "missing_supabase_token", meaning: "Bearer Supabase access token missing." },
      { status: 403, code: "user_inactive", meaning: "User account disabled or missing org assignment." },
    ],
  },
  {
    id: "v1-trips-list",
    method: "GET",
    path: "/api/v1/trips",
    title: "List Organization Trips",
    category: "Trips & Dispatch",
    access: "Staff, or a driver (own trips only)",
    description:
      "Paginated trip listing scoped to the authenticated organization. A driver account always receives only its own trips: driverId and unassigned are ignored (the open pool is /declined-trips). Passenger accounts get 403.",
    headers: DUAL_MOBILE_HEADERS,
    queryParams: [
      { name: "from", type: "YYYY-MM-DD", description: "Filter trips with trip_date >= from.", example: "2026-12-01" },
      { name: "to", type: "YYYY-MM-DD", description: "Filter trips with trip_date <= to.", example: "2026-12-10" },
      { name: "status", type: "enum", description: "pending | started | pickedUp | dropping | droppedOff | completed | cancelled", example: "pending" },
      { name: "driverId", type: "number", description: "Filter by assigned driver ID.", example: "19" },
      { name: "unassigned", type: "1 | true", description: "Filter open unassigned pool trips (driver_id IS NULL).", example: "1" },
      { name: "limit", type: "number", description: "Page size (1–200, default 50).", example: "50" },
      { name: "offset", type: "number", description: "Pagination offset (default 0).", example: "0" },
    ],
    sampleResponseStatus: 200,
    sampleResponse: JSON.stringify(
      {
        ok: true,
        data: {
          items: [
            {
              id: 1042,
              trip_number: "BP-839210",
              trip_date: "2026-12-10",
              trip_time_only: "09:30:00",
              appointment_date: "2026-12-10",
              appointment_time_only: "10:00:00",
              trip_status: "pending",
              trip_type: "one",
              trip_way: "appt",
              space_type: "wch",
              wheel_chair: true,
              passenger_id: 88,
              driver_id: 19,
              funding_source: 4,
              pick_up_address: { street: "120 Oak St", city: "Columbus", state: "OH", zipcode: "43215" },
              drop_off_address: { street: "450 Medical Pkwy", city: "Columbus", state: "OH", zipcode: "43210" },
              pickup_latlong: "39.9612,-82.9988",
              drop_latlong: "39.9945,-83.0182",
              pick_up_otp: "4812",
            },
          ],
          limit: 50,
          offset: 0,
          total: 1,
        },
      },
      null,
      2
    ),
    errors: [
      { status: 401, code: "invalid_supabase_token", meaning: "Expired or invalid Supabase session JWT." },
    ],
  },
  {
    id: "v1-trips-create",
    method: "POST",
    path: "/api/v1/trips",
    title: "Create Trip",
    category: "Trips & Dispatch",
    access: "Dispatcher / Admin",
    description:
      "Creates a new trip inside the user's organization with auto-generated trip_number, unique_trip_number, and pickup OTP if a driver is assigned.",
    headers: JSON_DUAL_MOBILE_HEADERS,
    bodyFields: [
      { name: "passengerId", type: "number", required: true, description: "Passenger record ID." },
      { name: "driverId", type: "number | null", description: "Optional assigned driver ID." },
      { name: "fundingSourceId", type: "number | null", description: "Contractor / broker source ID." },
      { name: "tripDate", type: "YYYY-MM-DD", required: true, description: "Scheduled pickup date." },
      { name: "tripTime", type: "string", required: true, description: "Pickup time (HH:mm or HH:mm:ss)." },
      { name: "appointmentDate", type: "YYYY-MM-DD | null", description: "Appointment date; defaults to tripDate." },
      { name: "appointmentTime", type: "string | null", description: "Appointment time; defaults to tripTime." },
      { name: "returnTripDate", type: "YYYY-MM-DD | null", description: "Round-trip only: return pickup date." },
      { name: "returnTripTime", type: "string | null", description: "Round-trip only: return pickup time." },
      { name: "returnAppointmentDate", type: "YYYY-MM-DD | null", description: "Round-trip only: return appointment date." },
      { name: "returnAppointmentTime", type: "string | null", description: "Round-trip only: return appointment time." },
      { name: "tripType", type: "\"one\" | \"round\"", description: "Defaults to \"one\"." },
      { name: "tripWay", type: "\"appt\" | \"ret\" | \"custom\"", description: "Defaults to \"appt\"." },
      { name: "spaceType", type: "\"amb\" | \"wch\" | \"str\" | \"brk\"", description: "Mobility space type." },
      { name: "wheelChair", type: "boolean", description: "Wheelchair flag." },
      { name: "pickUpAddress", type: "object", required: true, description: "Structured address JSON ({ street, city, state, zipcode })." },
      { name: "dropOffAddress", type: "object", required: true, description: "Structured drop-off address JSON." },
      { name: "pickupLatlong", type: "string | { lat, lon } | null", description: "Pickup GPS coordinates." },
      { name: "dropLatlong", type: "string | { lat, lon } | null", description: "Drop-off GPS coordinates." },
      { name: "pickupComment", type: "string | null", description: "Pickup instructions." },
      { name: "dropoffComment", type: "string | null", description: "Drop-off instructions." },
      { name: "returnPickupComment", type: "string | null", description: "Round-trip return pickup instructions." },
      { name: "returnDropoffComment", type: "string | null", description: "Round-trip return drop-off instructions." },
      { name: "authorization", type: "string | null", description: "Payer prior-authorization code." },
      { name: "chargesPerMile", type: "string | number | null", description: "Per-mile billing rate." },
      { name: "fixedCharges", type: "string | number | null", description: "Fixed base billing charge." },
      { name: "extraPassengers", type: "Array<object>", description: "Escort / extra passenger list." },
    ],
    sampleRequestBody: JSON.stringify(
      {
        passengerId: 88,
        driverId: 19,
        fundingSourceId: 4,
        tripDate: "2026-12-11",
        tripTime: "08:45:00",
        appointmentTime: "09:15:00",
        tripType: "one",
        spaceType: "wch",
        wheelChair: true,
        pickUpAddress: { street: "120 Oak St", city: "Columbus", state: "OH", zipcode: "43215" },
        dropOffAddress: { street: "450 Medical Pkwy", city: "Columbus", state: "OH", zipcode: "43210" },
        pickupLatlong: "39.9612,-82.9988",
        dropLatlong: "39.9945,-83.0182",
        pickupComment: "Side ramp entrance",
      },
      null,
      2
    ),
    sampleResponseStatus: 201,
    sampleResponse: JSON.stringify(
      {
        ok: true,
        data: {
          id: 1043,
          org_id: 3,
          trip_number: "BP-912480",
          unique_trip_number: "3_BP-912480",
          trip_status: "pending",
          pick_up_otp: "5391",
        },
      },
      null,
      2
    ),
    errors: [
      { status: 400, code: "invalid_payload", meaning: "Validation error in trip fields." },
      { status: 403, code: "forbidden", meaning: "Requires dispatch write permission." },
    ],
  },
  {
    id: "v1-trips-get",
    method: "GET",
    path: "/api/v1/trips/:id",
    title: "Get Single Trip",
    category: "Trips & Dispatch",
    access: "All Org Users (Drivers: own assigned trips)",
    description: "Fetches full trip details by ID within the organization.",
    headers: DUAL_MOBILE_HEADERS,
    pathParams: [{ name: "id", type: "number", required: true, description: "Trip ID." }],
    sampleResponseStatus: 200,
    sampleResponse: JSON.stringify(
      {
        ok: true,
        data: {
          id: 1042,
          trip_number: "BP-839210",
          trip_status: "pickedUp",
          passenger_id: 88,
          driver_id: 19,
        },
      },
      null,
      2
    ),
    errors: [
      { status: 403, code: "forbidden", meaning: "Driver attempted to read a trip assigned to another driver." },
      { status: 404, code: "not_found", meaning: "Trip does not exist in this org." },
    ],
  },
  {
    id: "v1-trips-patch",
    method: "PATCH",
    path: "/api/v1/trips/:id",
    title: "Update Trip Status or Dispatch Fields",
    category: "Trips & Dispatch",
    access: "Dispatcher / Assigned Driver",
    description:
      "Dispatchers can edit schedule, return legs, addresses/coordinates, billing, driver assignment, and notes. Assigned drivers can update tripStatus, apptCompleted, locationVerifiedByUser, actualTime, mileage, and leg comments on their own trips.",
    headers: JSON_DUAL_MOBILE_HEADERS,
    pathParams: [{ name: "id", type: "number", required: true, description: "Trip ID." }],
    bodyFields: [
      { name: "tripStatus", type: "enum", description: "pending | started | pickedUp | dropping | droppedOff | completed | cancelled" },
      { name: "driverId", type: "number | null", description: "Dispatcher-only: assign or unassign driver." },
      { name: "tripDate", type: "YYYY-MM-DD", description: "Dispatcher-only: reschedule trip date." },
      { name: "tripTime", type: "string", description: "Dispatcher-only: reschedule pickup time." },
      { name: "appointmentDate", type: "YYYY-MM-DD | null", description: "Dispatcher-only: appointment date." },
      { name: "appointmentTime", type: "string | null", description: "Dispatcher-only: appointment time." },
      { name: "returnTripDate", type: "YYYY-MM-DD | null", description: "Dispatcher-only: return trip date." },
      { name: "returnTripTime", type: "string | null", description: "Dispatcher-only: return pickup time." },
      { name: "returnAppointmentDate", type: "YYYY-MM-DD | null", description: "Dispatcher-only: return appointment date." },
      { name: "returnAppointmentTime", type: "string | null", description: "Dispatcher-only: return appointment time." },
      { name: "tripType", type: "\"one\" | \"round\"", description: "Dispatcher-only: trip type." },
      { name: "tripWay", type: "\"appt\" | \"ret\" | \"custom\"", description: "Dispatcher-only: trip leg direction." },
      { name: "spaceType", type: "\"amb\" | \"wch\" | \"str\" | \"brk\"", description: "Dispatcher-only: space type." },
      { name: "wheelChair", type: "boolean", description: "Dispatcher-only: wheelchair flag." },
      { name: "fundingSourceId", type: "number | null", description: "Dispatcher-only: contractor/funding source ID." },
      { name: "pickUpAddress", type: "object", description: "Dispatcher-only: updated pickup address JSON." },
      { name: "dropOffAddress", type: "object", description: "Dispatcher-only: updated drop-off address JSON." },
      { name: "pickupLatlong", type: "string | { lat, lon } | null", description: "Dispatcher-only: pickup coordinates." },
      { name: "dropLatlong", type: "string | { lat, lon } | null", description: "Dispatcher-only: drop-off coordinates." },
      { name: "locationVerifiedByUser", type: "boolean", description: "GPS location verified flag." },
      { name: "apptCompleted", type: "boolean", description: "Appointment leg completed flag." },
      { name: "actualTime", type: "object", description: "Actual timestamps JSON ({ pickup: { pickup, drop }, return: ... })." },
      { name: "mileage", type: "object", description: "Mileage JSON ({ pickup: { miles, miles_covered } })." },
      { name: "pickupComment", type: "string | null", description: "Pickup instructions / note." },
      { name: "dropoffComment", type: "string | null", description: "Drop-off instructions / note." },
      { name: "returnPickupComment", type: "string | null", description: "Return pickup instructions." },
      { name: "returnDropoffComment", type: "string | null", description: "Return drop-off instructions." },
      { name: "authorization", type: "string | null", description: "Dispatcher-only: prior-authorization number." },
      { name: "chargesPerMile", type: "string | number | null", description: "Dispatcher-only: per-mile rate." },
      { name: "fixedCharges", type: "string | number | null", description: "Dispatcher-only: fixed charge." },
      { name: "extraPassengers", type: "Array<object>", description: "Dispatcher-only: extra passengers JSON." },
    ],
    sampleRequestBody: JSON.stringify(
      {
        tripStatus: "pickedUp",
        actualTime: {
          pickup: { pickup: "2026-12-10T09:32:10.000Z" },
        },
      },
      null,
      2
    ),
    sampleResponseStatus: 200,
    sampleResponse: JSON.stringify(
      {
        ok: true,
        data: {
          id: 1042,
          trip_status: "pickedUp",
          actual_time: { pickup: { pickup: "2026-12-10T09:32:10.000Z" } },
        },
      },
      null,
      2
    ),
    errors: [
      { status: 403, code: "forbidden", meaning: "Driver tried to reassign driver/date or access another driver's trip." },
      { status: 404, code: "not_found", meaning: "Trip not found." },
    ],
  },
  {
    id: "v1-drivers-list",
    method: "GET",
    path: "/api/v1/drivers",
    title: "List Organization Drivers",
    category: "Drivers & Telemetry",
    access: "Staff (Dispatch / Admin); drivers and passengers get 403",
    description:
      "Lists all drivers in the organization joined with user contact metadata and currently assigned vehicle.",
    headers: DUAL_MOBILE_HEADERS,
    sampleResponseStatus: 200,
    sampleResponse: JSON.stringify(
      {
        ok: true,
        data: {
          items: [
            {
              id: 19,
              uuid: "5e12b...",
              license_no: "OH-882910",
              on_break: false,
              is_inactive: false,
              last_location: "39.9641,-83.0011",
              speed: 28.4,
              user: { id: 42, name: "Alex Rivera", email: "alex@example.com", mobile: "+16145550192" },
              vehicle: { id: 7, name: "Van 07", license_plate: "OH-492X", in_active: false },
            },
          ],
        },
      },
      null,
      2
    ),
    errors: [{ status: 401, code: "invalid_supabase_token", meaning: "Invalid or expired user token." }],
  },
  {
    id: "v1-drivers-get",
    method: "GET",
    path: "/api/v1/drivers/:id",
    title: "Get Driver Profile & Vehicle",
    category: "Drivers & Telemetry",
    access: "Staff, or the driver themself",
    description: "Returns a single driver's profile, break/location telemetry, user record, and assigned vehicle.",
    headers: DUAL_MOBILE_HEADERS,
    pathParams: [{ name: "id", type: "number", required: true, description: "Driver ID." }],
    sampleResponseStatus: 200,
    sampleResponse: JSON.stringify(
      {
        ok: true,
        data: {
          id: 19,
          on_break: false,
          last_location: "39.9641,-83.0011",
          speed: 28.4,
          user: { id: 42, name: "Alex Rivera" },
          vehicle: { id: 7, name: "Van 07" },
        },
      },
      null,
      2
    ),
    errors: [{ status: 404, code: "not_found", meaning: "Driver ID not found in org." }],
  },
  {
    id: "v1-drivers-patch",
    method: "PATCH",
    path: "/api/v1/drivers/:id",
    title: "Update Driver Telemetry or Status",
    category: "Drivers & Telemetry",
    access: "Driver Self / Driver Manager",
    description:
      "Driver mobile apps can update their own live GPS coordinates, speed, break status, and event labels. Managers can also update licenseNo and isInactive.",
    headers: JSON_DUAL_MOBILE_HEADERS,
    pathParams: [{ name: "id", type: "number", required: true, description: "Driver ID." }],
    bodyFields: [
      { name: "lastLocation", type: "{ lat, lon } | string", description: "Live GPS coordinate object or \"lat,lon\" string." },
      { name: "speed", type: "number | null", description: "Current vehicle speed." },
      { name: "onBreak", type: "boolean", description: "Toggle driver break state." },
      { name: "pullOutTime", type: "string | null", description: "Shift pull-out timestamp." },
      { name: "pullInTime", type: "string | null", description: "Shift pull-in timestamp." },
      { name: "lastEvent", type: "string | null", description: "Latest dispatch event text." },
      { name: "nextEvent", type: "string | null", description: "Upcoming stop summary." },
      { name: "licenseNo", type: "string | null", description: "Manager-only: driver license number." },
      { name: "licenseClass", type: "string | null", description: "Manager-only: driver license class." },
      { name: "licenseIssueDate", type: "string | null", description: "Manager-only: license issue date." },
      { name: "licenseExpiryDate", type: "string | null", description: "Manager-only: license expiry date." },
      { name: "emergencyContactName", type: "string | null", description: "Manager-only: emergency contact name." },
      { name: "emergencyContactNumber", type: "string | null", description: "Manager-only: emergency contact phone." },
      { name: "dob", type: "string | null", description: "Manager-only: date of birth." },
      { name: "organDonor", type: "boolean | null", description: "Manager-only: organ donor flag." },
      { name: "bloodGroup", type: "string | null", description: "Manager-only: blood group." },
      { name: "comment", type: "string | null", description: "Manager-only: driver notes." },
      { name: "clientCode", type: "string | null", description: "Manager-only: external driver code." },
      { name: "isInactive", type: "boolean", description: "Manager-only: activate/deactivate driver." },
    ],
    sampleRequestBody: JSON.stringify(
      {
        lastLocation: { lat: 39.9652, lon: -83.0024 },
        speed: 31.2,
        onBreak: false,
        lastEvent: "En route to pickup",
      },
      null,
      2
    ),
    sampleResponseStatus: 200,
    sampleResponse: JSON.stringify(
      {
        ok: true,
        data: {
          id: 19,
          last_location: "39.9652,-83.0024",
          speed: 31.2,
          on_break: false,
          last_event: "En route to pickup",
        },
      },
      null,
      2
    ),
    errors: [
      { status: 403, code: "forbidden", meaning: "Driver attempted to change restricted license/active flags or another driver." },
    ],
  },
  {
    id: "v1-track-get",
    method: "GET",
    path: "/api/v1/track-record/:tripId",
    title: "Get Recorded GPS Breadcrumbs",
    category: "GPS Track Record",
    access: "All Org Users (Drivers: own assigned trips)",
    description:
      "Fetches trip coordinates and chronological trip_routes GPS breadcrumb trace.",
    headers: DUAL_MOBILE_HEADERS,
    pathParams: [{ name: "tripId", type: "number", required: true, description: "Trip ID." }],
    sampleResponseStatus: 200,
    sampleResponse: JSON.stringify(
      {
        ok: true,
        data: {
          trip: {
            id: 1042,
            driver_id: 19,
            trip_number: "BP-839210",
            trip_status: "pickedUp",
            pickup_latlong: "39.9612,-82.9988",
            drop_latlong: "39.9945,-83.0182",
          },
          breadcrumbs: [
            { id: 5101, lat_lon: "39.9612,-82.9988", created_at: "2026-12-10T09:30:05.000Z" },
            { id: 5102, lat_lon: "39.9630,-83.0002", created_at: "2026-12-10T09:30:20.000Z" },
          ],
        },
      },
      null,
      2
    ),
    errors: [{ status: 404, code: "not_found", meaning: "Trip not found." }],
  },
  {
    id: "v1-track-post",
    method: "POST",
    path: "/api/v1/track-record/:tripId",
    title: "Upload GPS Breadcrumbs",
    category: "GPS Track Record",
    access: "Assigned Driver / Dispatcher",
    description:
      "Uploads a single { lat, lon } coordinate or batch of up to 200 points into trip_routes for an active trip.",
    headers: JSON_DUAL_MOBILE_HEADERS,
    pathParams: [{ name: "tripId", type: "number", required: true, description: "Trip ID." }],
    bodyFields: [
      { name: "points", type: "Array<{ lat, lon }>", description: "Batch array (1–200 points); or send top-level { lat, lon }." },
    ],
    sampleRequestBody: JSON.stringify(
      {
        points: [
          { lat: 39.9635, lon: -83.0009 },
          { lat: 39.9648, lon: -83.0021 },
        ],
      },
      null,
      2
    ),
    sampleResponseStatus: 201,
    sampleResponse: JSON.stringify(
      {
        ok: true,
        data: {
          inserted: 2,
          items: [
            { id: 5103, lat_lon: "39.9635,-83.0009", created_at: "2026-12-10T09:31:00.000Z" },
            { id: 5104, lat_lon: "39.9648,-83.0021", created_at: "2026-12-10T09:31:15.000Z" },
          ],
        },
      },
      null,
      2
    ),
    errors: [
      { status: 400, code: "invalid_payload", meaning: "Coordinates out of range or batch exceeds 200 points." },
      { status: 403, code: "forbidden", meaning: "Trip is not assigned to the calling driver." },
    ],
  },
  {
    id: "v1-passengers-list",
    method: "GET",
    path: "/api/v1/passengers",
    title: "List & Search Passengers",
    category: "Passengers & Fleet",
    access: "Staff (Dispatch / Admin); drivers and passengers get 403",
    description: "Returns paginated passengers enriched with user name, mobile, email, and home address.",
    headers: DUAL_MOBILE_HEADERS,
    queryParams: [
      { name: "q", type: "string", description: "Optional search filter on name, mobile, or client_code." },
      { name: "limit", type: "number", description: "Page size (1–200, default 50)." },
      { name: "offset", type: "number", description: "Pagination offset (default 0)." },
    ],
    sampleResponseStatus: 200,
    sampleResponse: JSON.stringify(
      {
        ok: true,
        data: {
          items: [
            {
              id: 88,
              uuid: "a41c...",
              name: "Jordan Taylor",
              mobile: "+16145550144",
              client_code: "MED-9921",
              is_active: true,
            },
          ],
          limit: 50,
          offset: 0,
          total: 1,
        },
      },
      null,
      2
    ),
    errors: [{ status: 401, code: "invalid_supabase_token", meaning: "Unauthorized session token." }],
  },
  {
    id: "v1-passengers-create",
    method: "POST",
    path: "/api/v1/passengers",
    title: "Create Passenger",
    category: "Passengers & Fleet",
    access: "Passenger Manager / Admin",
    description: "Creates linked users + passengers records inside the organization (with automatic rollback if step 2 fails).",
    headers: JSON_DUAL_MOBILE_HEADERS,
    bodyFields: [
      { name: "name", type: "string", required: true, description: "Passenger full name." },
      { name: "mobile", type: "string | null", description: "Contact phone number." },
      { name: "email", type: "string | null", description: "Valid email address." },
      { name: "clientCode", type: "string | null", description: "Member / Medicaid client code." },
      { name: "address", type: "object | null", description: "Structured address JSON." },
      { name: "comment", type: "string | null", description: "Mobility or pickup notes." },
    ],
    sampleRequestBody: JSON.stringify(
      {
        name: "Jordan Taylor",
        mobile: "+16145550144",
        clientCode: "MED-9921",
        address: { street: "120 Oak St", city: "Columbus", state: "OH", zipcode: "43215" },
      },
      null,
      2
    ),
    sampleResponseStatus: 201,
    sampleResponse: JSON.stringify(
      {
        ok: true,
        data: { id: 89, name: "Jordan Taylor", client_code: "MED-9921", is_active: true },
      },
      null,
      2
    ),
    errors: [{ status: 403, code: "forbidden", meaning: "Requires passenger management permission." }],
  },
  {
    id: "v1-vehicles-list",
    method: "GET",
    path: "/api/v1/vehicles",
    title: "List Organization Vehicles",
    category: "Passengers & Fleet",
    access: "Staff (Dispatch / Admin); drivers and passengers get 403",
    description: "Lists fleet vehicles configured in the organization.",
    headers: DUAL_MOBILE_HEADERS,
    sampleResponseStatus: 200,
    sampleResponse: JSON.stringify(
      {
        ok: true,
        data: {
          items: [
            { id: 7, name: "Van 07", license_plate: "OH-492X", driver_id: 19, in_active: false },
          ],
        },
      },
      null,
      2
    ),
    errors: [{ status: 401, code: "invalid_supabase_token", meaning: "Unauthorized." }],
  },
  {
    id: "v1-funding-list",
    method: "GET",
    path: "/api/v1/funding-sources",
    title: "List Contractor / Funding Sources",
    category: "Passengers & Fleet",
    access: "Staff (Dispatch / Admin); drivers and passengers get 403",
    description: "Lists payers, brokers, and funding sources for the organization.",
    headers: DUAL_MOBILE_HEADERS,
    sampleResponseStatus: 200,
    sampleResponse: JSON.stringify(
      {
        ok: true,
        data: { items: [{ id: 4, name: "State Medicaid Broker" }] },
      },
      null,
      2
    ),
    errors: [{ status: 401, code: "invalid_supabase_token", meaning: "Unauthorized." }],
  },
  {
    id: "v1-trips-assign",
    method: "POST",
    path: "/api/v1/trips/:id/assign",
    title: "Assign or Reassign Driver to Trip",
    category: "Trips & Dispatch",
    access: "Dispatcher / Admin",
    description:
      "Assigns or changes the driver on a trip (or unassigns with driverId: null), generates missing pickup/return OTPs, and optionally dispatches a driver push alert. A previously assigned, different driver is always told the trip was reassigned.",
    headers: JSON_DUAL_MOBILE_HEADERS,
    pathParams: [{ name: "id", type: "number", required: true, description: "Trip ID." }],
    bodyFields: [
      { name: "driverId", type: "number | null", required: true, description: "Target driver ID in org, or null to unassign." },
      { name: "notifyDriver", type: "boolean", description: "When true, dispatches push/SMS notification to the assigned driver." },
    ],
    sampleRequestBody: JSON.stringify(
      {
        driverId: 24,
        notifyDriver: true,
      },
      null,
      2
    ),
    sampleResponseStatus: 200,
    sampleResponse: JSON.stringify(
      {
        ok: true,
        data: {
          trip: {
            id: 1042,
            trip_number: "BP-839210",
            driver_id: 24,
            trip_status: "pending",
            pick_up_otp: "4812",
            return_pick_up_otp: null,
          },
          notificationSent: true,
        },
      },
      null,
      2
    ),
    errors: [
      { status: 400, code: "invalid_state", meaning: "Cannot reassign a completed or cancelled trip." },
      { status: 403, code: "forbidden", meaning: "Requires dispatch write permission." },
      { status: 404, code: "not_found", meaning: "Trip not found in organization." },
    ],
  },
  {
    id: "v1-trips-cancel",
    method: "POST",
    path: "/api/v1/trips/:id/cancel",
    title: "Cancel Trip or Release to Declined Pool",
    category: "Trips & Dispatch",
    access: "Dispatcher / Assigned Driver",
    description:
      "Either cancels a trip outright (releaseToPool: false) or releases it back into the unassigned declined pool (trips_cancelled_by_users with is_resolved: false) so another driver can pick it up. The portal sends the pushes itself: passenger, desktop users (driver-initiated) or the previous driver (dispatch-initiated), and a Trip Available broadcast to drivers when released.",
    headers: JSON_DUAL_MOBILE_HEADERS,
    pathParams: [{ name: "id", type: "number", required: true, description: "Trip ID." }],
    bodyFields: [
      { name: "reason", type: "string", description: "Reason for cancellation or driver decline." },
      { name: "releaseToPool", type: "boolean", description: "Defaults to true for drivers (releases driver_id=null to pool) and false for dispatchers (sets trip_status=cancelled)." },
    ],
    sampleRequestBody: JSON.stringify(
      {
        reason: "Vehicle maintenance issue",
        releaseToPool: true,
      },
      null,
      2
    ),
    sampleResponseStatus: 200,
    sampleResponse: JSON.stringify(
      {
        ok: true,
        data: {
          trip: { id: 1042, driver_id: null, trip_status: "pending" },
          releasedToPool: true,
          declinedEntry: { id: 57, org_id: 3, trip_id: 1042, cancelled_by: 19, reason: "Vehicle maintenance issue", is_resolved: false },
        },
      },
      null,
      2
    ),
    errors: [
      { status: 400, code: "invalid_state", meaning: "Completed trips cannot be cancelled." },
      { status: 403, code: "forbidden", meaning: "Driver can only cancel their own assigned trip." },
    ],
  },
  {
    id: "v1-trips-no-show",
    method: "POST",
    path: "/api/v1/trips/:id/no-show",
    title: "Mark Passenger No-show",
    category: "Trips & Dispatch",
    access: "Dispatcher / Assigned Driver",
    description:
      "The passenger wasn't there. Cancels the trip with no_show_at set (reason \"No-show\"), and cancels the return leg too when the organization's Dispatch rules auto-cancel it on a no-show. Adds a no_show entry to the trip's history, like Mark no-show in the portal.",
    headers: JSON_DUAL_MOBILE_HEADERS,
    pathParams: [{ name: "id", type: "number", required: true, description: "Trip ID." }],
    bodyFields: [{ name: "note", type: "string", description: "Optional, up to 500 characters: what the driver saw (kept in the trip history)." }],
    sampleRequestBody: JSON.stringify({ note: "Waited 10 minutes, no answer at the door" }, null, 2),
    sampleResponseStatus: 200,
    sampleResponse: JSON.stringify(
      { ok: true, data: { tripId: 1042, tripStatus: "cancelled", noShow: true, returnCancelled: true } },
      null,
      2
    ),
    errors: [
      { status: 403, code: "forbidden", meaning: "Driver can only mark their own assigned trip." },
      { status: 404, code: "not_found", meaning: "Trip not found in organization." },
      { status: 409, code: "invalid_state", meaning: "The trip is already cancelled or completed." },
    ],
  },
  {
    id: "v1-trips-claim",
    method: "POST",
    path: "/api/v1/trips/:id/claim",
    title: "Claim Unassigned or Cancelled Trip",
    category: "Trips & Dispatch",
    access: "Driver (Self) / Dispatcher",
    description:
      "Allows another driver (or dispatcher on a driver's behalf) to pick up an unassigned or cancelled pool trip, resetting status to pending and resolving open declined-pool logs. The portal then pushes to the trip's passenger and to desktop users (and to the driver when dispatch claims for them).",
    headers: JSON_DUAL_MOBILE_HEADERS,
    pathParams: [{ name: "id", type: "number", required: true, description: "Trip ID." }],
    bodyFields: [
      { name: "driverId", type: "number", description: "Optional for drivers (uses authenticated driverId); required for dispatchers." },
    ],
    sampleRequestBody: JSON.stringify({ driverId: 24 }, null, 2),
    sampleResponseStatus: 200,
    sampleResponse: JSON.stringify(
      {
        ok: true,
        data: {
          trip: { id: 1042, driver_id: 24, trip_status: "pending", pick_up_otp: "4812" },
          claimedByDriverId: 24,
        },
      },
      null,
      2
    ),
    errors: [
      { status: 400, code: "invalid_state", meaning: "Completed trips cannot be claimed." },
      { status: 409, code: "already_assigned", meaning: "Trip is already assigned to another driver." },
    ],
  },
  {
    id: "v1-declined-list",
    method: "GET",
    path: "/api/v1/declined-trips",
    title: "List Declined & Cancelled Pool Trips",
    category: "Declined Trips & Pool",
    access: "All Org Users",
    description:
      "Returns paginated rows from trips_cancelled_by_users joined with full trip details, supporting open pool filtering via unresolved=1.",
    headers: DUAL_MOBILE_HEADERS,
    queryParams: [
      { name: "from", type: "YYYY-MM-DD", description: "Filter trip_date >= from." },
      { name: "to", type: "YYYY-MM-DD", description: "Filter trip_date <= to." },
      { name: "unresolved", type: "1 | true", description: "Filter only open pool entries where is_resolved = false." },
      { name: "limit", type: "number", description: "Page size (1–200, default 50)." },
      { name: "offset", type: "number", description: "Pagination offset (default 0)." },
    ],
    sampleResponseStatus: 200,
    sampleResponse: JSON.stringify(
      {
        ok: true,
        data: {
          items: [
            {
              id: 57,
              trip_id: 1042,
              reason: "Vehicle maintenance issue",
              is_resolved: false,
              trip: { id: 1042, trip_number: "BP-839210", trip_date: "2026-12-10", trip_status: "pending" },
            },
          ],
          limit: 50,
          offset: 0,
          total: 1,
        },
      },
      null,
      2
    ),
    errors: [{ status: 401, code: "invalid_supabase_token", meaning: "Unauthorized." }],
  },
  {
    id: "v1-declined-resolve",
    method: "POST",
    path: "/api/v1/declined-trips/:id/resolve",
    title: "Resolve Declined Pool Entry",
    category: "Declined Trips & Pool",
    access: "Dispatcher / Admin",
    description:
      "Resolves a declined pool entry by either assigning a new driver (action: 'assign') or permanently cancelling the trip (action: 'cancel').",
    headers: JSON_DUAL_MOBILE_HEADERS,
    pathParams: [{ name: "id", type: "number", required: true, description: "Declined log row ID." }],
    bodyFields: [
      { name: "action", type: "\"assign\" | \"cancel\"", required: true, description: "Resolution action." },
      { name: "driverId", type: "number", description: "Required when action is 'assign'." },
    ],
    sampleRequestBody: JSON.stringify({ action: "assign", driverId: 24 }, null, 2),
    sampleResponseStatus: 200,
    sampleResponse: JSON.stringify(
      {
        ok: true,
        data: {
          declinedEntry: { id: 57, trip_id: 1042, is_resolved: true, accepted_by: 24 },
          trip: { id: 1042, driver_id: 24, trip_status: "pending" },
        },
      },
      null,
      2
    ),
    errors: [
      { status: 403, code: "forbidden", meaning: "Requires dispatch permission." },
      { status: 404, code: "not_found", meaning: "Declined pool record not found." },
    ],
  },
  {
    id: "v1-drivers-runs-list",
    method: "GET",
    path: "/api/v1/drivers/runs",
    title: "List Driver Pull-In / Pull-Out Runs",
    category: "Drivers & Telemetry",
    access: "Driver (Self) / Dispatchers",
    description:
      "Lists shift pull-out and pull-in odometer logs from pull_in_out_history. Drivers are automatically scoped to their own runs.",
    headers: DUAL_MOBILE_HEADERS,
    queryParams: [
      { name: "from", type: "YYYY-MM-DD", description: "Start date filter on created_at." },
      { name: "to", type: "YYYY-MM-DD", description: "End date filter on created_at." },
      { name: "driverId", type: "number", description: "Optional driver ID filter (admin/dispatcher only)." },
      { name: "vehicleId", type: "number", description: "Only runs recorded in this vehicle." },
      { name: "limit", type: "number", description: "Max rows (1–200, default 100)." },
    ],
    sampleResponseStatus: 200,
    sampleResponse: JSON.stringify(
      {
        ok: true,
        data: {
          items: [
            {
              id: 312,
              driver_id: 19,
              pull_type: "pullOut",
              odometer_reading: "48210",
              lat_lon: "39.9612,-82.9988",
              time: "2026-12-10T07:45:00.000Z",
            },
          ],
        },
      },
      null,
      2
    ),
    errors: [{ status: 401, code: "invalid_supabase_token", meaning: "Unauthorized." }],
  },
  {
    id: "v1-drivers-runs-create",
    method: "POST",
    path: "/api/v1/drivers/runs",
    title: "Log Driver Pull-Out or Pull-In",
    category: "Drivers & Telemetry",
    access: "Driver (Self) / Driver Manager",
    description:
      "Records a shift pullOut or pullIn event with odometer reading and GPS coordinates, and updates the driver's pull_out_time / pull_in_time and last_location.",
    headers: JSON_DUAL_MOBILE_HEADERS,
    bodyFields: [
      { name: "pullType", type: "\"pullOut\" | \"pullIn\"", required: true, description: "Shift boundary type." },
      { name: "odometerReading", type: "string | number", required: true, description: "Vehicle odometer value. Must not be lower than the vehicle's previous reading (409 odometer_decreased)." },
      { name: "vehicleId", type: "number", description: "Vehicle the reading was taken in. Defaults to the vehicle assigned to the driver." },
      { name: "latLon", type: "string | { lat, lon }", description: "Optional shift start/end GPS position." },
      { name: "time", type: "ISO timestamp", description: "Optional timestamp (defaults to server now)." },
      { name: "driverId", type: "number", description: "Optional for drivers (defaults to self); used by managers." },
    ],
    sampleRequestBody: JSON.stringify(
      {
        pullType: "pullOut",
        odometerReading: "48210",
        latLon: { lat: 39.9612, lon: -82.9988 },
      },
      null,
      2
    ),
    sampleResponseStatus: 201,
    sampleResponse: JSON.stringify(
      {
        ok: true,
        data: { id: 312, driver_id: 19, pull_type: "pullOut", odometer_reading: "48210" },
      },
      null,
      2
    ),
    errors: [
      { status: 403, code: "forbidden", meaning: "Drivers can only log runs for themselves." },
      { status: 409, code: "odometer_decreased", meaning: "Reading is lower than this vehicle's previous reading; response includes lastReading." },
      { status: 409, code: "vehicle_ambiguous", meaning: "Several vehicles assigned to the driver; pass vehicleId." },
    ],
  },
  {
    id: "v1-vehicles-odometer",
    method: "GET",
    path: "/api/v1/vehicles/:id/odometer",
    title: "Get Vehicle Odometer History",
    category: "Passengers & Fleet",
    access: "Dispatchers / Driver (assigned vehicle)",
    description:
      "Last odometer reading and pull-in/pull-out history of one vehicle across all drivers who used it.",
    headers: DUAL_MOBILE_HEADERS,
    queryParams: [{ name: "limit", type: "number", description: "Max rows (1–200, default 50)." }],
    sampleResponseStatus: 200,
    sampleResponse: JSON.stringify(
      {
        ok: true,
        data: {
          vehicle: { id: 7, name: "XYZ", licensePlate: "ABC123", assignedDriverId: 19 },
          lastReading: { odometer: 8500, time: "2026-12-10T16:00:00.000Z", pullType: "pullIn", driverId: 19 },
          items: [],
        },
      },
      null,
      2
    ),
    errors: [{ status: 404, code: "not_found", meaning: "Vehicle not found." }],
  },
  {
    id: "v1-passengers-get",
    method: "GET",
    path: "/api/v1/passengers/:id",
    title: "Get Single Passenger",
    category: "Passengers & Fleet",
    access: "Staff, or the passenger themself",
    description: "Returns a single passenger joined with name, mobile, email, and home address.",
    headers: DUAL_MOBILE_HEADERS,
    pathParams: [{ name: "id", type: "number", required: true, description: "Passenger ID." }],
    sampleResponseStatus: 200,
    sampleResponse: JSON.stringify(
      {
        ok: true,
        data: { id: 88, name: "Jordan Taylor", mobile: "+16145550144", client_code: "MED-9921", is_active: true },
      },
      null,
      2
    ),
    errors: [{ status: 404, code: "not_found", meaning: "Passenger not found." }],
  },
  {
    id: "v1-passengers-patch",
    method: "PATCH",
    path: "/api/v1/passengers/:id",
    title: "Update Passenger Profile",
    category: "Passengers & Fleet",
    access: "Passenger Manager / Self",
    description: "Updates passenger profile fields across linked users and passengers tables.",
    headers: JSON_DUAL_MOBILE_HEADERS,
    pathParams: [{ name: "id", type: "number", required: true, description: "Passenger ID." }],
    bodyFields: [
      { name: "name", type: "string", description: "Full name." },
      { name: "mobile", type: "string | null", description: "Contact phone number." },
      { name: "email", type: "string | null", description: "Contact email." },
      { name: "address", type: "object | null", description: "Structured address JSON." },
      { name: "clientCode", type: "string | null", description: "Member / Medicaid ID." },
      { name: "comment", type: "string | null", description: "Mobility notes." },
      { name: "isActive", type: "boolean", description: "Active flag." },
    ],
    sampleRequestBody: JSON.stringify({ mobile: "+16145550199", comment: "Uses folding wheelchair" }, null, 2),
    sampleResponseStatus: 200,
    sampleResponse: JSON.stringify(
      {
        ok: true,
        data: { id: 88, name: "Jordan Taylor", mobile: "+16145550199", comment: "Uses folding wheelchair" },
      },
      null,
      2
    ),
    errors: [{ status: 403, code: "forbidden", meaning: "Requires passenger management permission." }],
  },
  {
    id: "v1-vehicles-create",
    method: "POST",
    path: "/api/v1/vehicles",
    title: "Create Fleet Vehicle",
    category: "Passengers & Fleet",
    access: "Vehicle Manager / Dispatcher",
    description: "Creates a new fleet vehicle in the organization.",
    headers: JSON_DUAL_MOBILE_HEADERS,
    bodyFields: [
      { name: "name", type: "string", required: true, description: "Vehicle display name." },
      { name: "licensePlate", type: "string | null", description: "License plate number." },
      { name: "vin", type: "string | null", description: "17-char VIN." },
      { name: "capacityType", type: "string | null", description: "e.g. wch, amb, str." },
      { name: "driverId", type: "number | null", description: "Optional assigned driver ID." },
    ],
    sampleRequestBody: JSON.stringify(
      { name: "Van 12", make: "Ford", model: "Transit", year: "2025", licensePlate: "OH-774K", driverId: 19 },
      null,
      2
    ),
    sampleResponseStatus: 201,
    sampleResponse: JSON.stringify({ ok: true, data: { id: 12, name: "Van 12", license_plate: "OH-774K" } }, null, 2),
    errors: [{ status: 403, code: "forbidden", meaning: "Requires vehicle or dispatch permission." }],
  },
  {
    id: "v1-vehicles-patch",
    method: "PATCH",
    path: "/api/v1/vehicles/:id",
    title: "Get / Update Vehicle & Driver Assignment",
    category: "Passengers & Fleet",
    access: "Vehicle Manager / Dispatcher",
    description: "Supports GET /api/v1/vehicles/:id and PATCH /api/v1/vehicles/:id to edit specs, active status, or assigned driverId.",
    headers: JSON_DUAL_MOBILE_HEADERS,
    pathParams: [{ name: "id", type: "number", required: true, description: "Vehicle ID." }],
    sampleRequestBody: JSON.stringify({ driverId: 24, isInactive: false }, null, 2),
    sampleResponseStatus: 200,
    sampleResponse: JSON.stringify({ ok: true, data: { id: 7, name: "Van 07", driver_id: 24, in_active: false } }, null, 2),
    errors: [{ status: 404, code: "not_found", meaning: "Vehicle not found." }],
  },
  {
    id: "v1-funding-create",
    method: "POST",
    path: "/api/v1/funding-sources",
    title: "Create Funding Source",
    category: "Passengers & Fleet",
    access: "Dispatcher / Admin",
    description: "Creates a contractor/payer funding source inside the organization.",
    headers: JSON_DUAL_MOBILE_HEADERS,
    bodyFields: [
      { name: "name", type: "string", required: true, description: "Funding source display name." },
      { name: "orgName", type: "string | null", description: "Parent broker or organization name." },
      { name: "contactPerson", type: "string | null", description: "Broker contact name." },
      { name: "contactNumber", type: "string | null", description: "Broker phone number." },
      { name: "email", type: "string | null", description: "Billing / dispatch email." },
      { name: "comment", type: "string | null", description: "Payer billing notes." },
      { name: "isActive", type: "boolean", description: "Active flag (default true)." },
    ],
    sampleRequestBody: JSON.stringify(
      { name: "CareSource NEMT", contactPerson: "Broker Desk", contactNumber: "+18005550101", isActive: true },
      null,
      2
    ),
    sampleResponseStatus: 201,
    sampleResponse: JSON.stringify({ ok: true, data: { id: 9, name: "CareSource NEMT", is_active: true } }, null, 2),
    errors: [{ status: 403, code: "forbidden", meaning: "Requires dispatch permission." }],
  },
  {
    id: "v1-funding-patch",
    method: "PATCH",
    path: "/api/v1/funding-sources/:id",
    title: "Get / Update Funding Source",
    category: "Passengers & Fleet",
    access: "Dispatcher / Admin",
    description: "Supports GET /api/v1/funding-sources/:id (all org users) and PATCH /api/v1/funding-sources/:id (dispatchers/admins) to update contact or active state.",
    headers: JSON_DUAL_MOBILE_HEADERS,
    pathParams: [{ name: "id", type: "number", required: true, description: "Funding source ID." }],
    sampleRequestBody: JSON.stringify({ contactNumber: "+18005550199", isActive: true }, null, 2),
    sampleResponseStatus: 200,
    sampleResponse: JSON.stringify({ ok: true, data: { id: 9, name: "CareSource NEMT", contact_number: "+18005550199", is_active: true } }, null, 2),
    errors: [
      { status: 403, code: "forbidden", meaning: "Requires dispatch permission." },
      { status: 404, code: "not_found", meaning: "Funding source not found." },
    ],
  },
  {
    id: "v1-trips-run-item",
    method: "GET",
    path: "/api/v1/trips/:id/run-item",
    title: "Get Settled Payment for Single Trip",
    category: "Earnings & Notifications",
    access: "Driver (Self) / Dispatcher / Driver Manager",
    description:
      "Returns the payment_run_items ledger line and open payout disputes for a single trip, without downloading the driver's full earnings history. runItem is null when no pay period covers the trip yet (normal for recent trips). Used by the driver app after trip completion for an immediate earnings refresh.",
    headers: DUAL_MOBILE_HEADERS,
    pathParams: [{ name: "id", type: "number", required: true, description: "Trip ID." }],
    sampleResponseStatus: 200,
    sampleResponse: JSON.stringify(
      {
        ok: true,
        data: {
          runItem: {
            id: 801,
            trip_id: 1042,
            payment_period_id: 14,
            profile_name: "Standard rate",
            currency: "USD",
            distance_billed: 7.3,
            distance_unit: "mile",
            base_amount: 25.0,
            distance_amount: 4.83,
            adjustment_amount: 0,
            multiplier: 1.0,
            gross_amount: 29.83,
            net_amount: 29.83,
            is_paid: false,
            paid_amount: 0,
          },
          disputes: [],
        },
      },
      null,
      2
    ),
    errors: [
      { status: 403, code: "forbidden", meaning: "Trip assigned to a different driver, or missing dispatch permission." },
      { status: 404, code: "not_found", meaning: "Trip not found in org." },
    ],
  },
  {
    id: "v1-driver-earnings",
    method: "GET",
    path: "/api/v1/driver-earnings",
    title: "Get Driver Earnings & Payout Breakdown",
    category: "Earnings & Notifications",
    access: "Driver (Self) / Dispatchers",
    description:
      "Returns payment_run_items breakdown, summarized gross/net/paid/unpaid totals, and trip_payout_disputes for the authenticated driver (or ?driverId= for dispatchers).",
    headers: DUAL_MOBILE_HEADERS,
    queryParams: [
      { name: "from", type: "YYYY-MM-DD", description: "Start trip_date filter." },
      { name: "to", type: "YYYY-MM-DD", description: "End trip_date filter." },
      { name: "driverId", type: "number", description: "Dispatcher filter; drivers are locked to their own driverId." },
      { name: "tripId", type: "number", description: "Filter to a single trip's run item and disputes (used for per-trip refresh after completion)." },
      { name: "limit", type: "number", description: "Max run items (1–500, default 200)." },
      { name: "offset", type: "number", description: "Pagination offset (default 0)." },
    ],
    sampleResponseStatus: 200,
    sampleResponse: JSON.stringify(
      {
        ok: true,
        data: {
          driverId: 19,
          totals: { gross: 420.5, net: 420.5, paid: 310, unpaid: 110.5, currency: "USD" },
          items: [{ id: 801, trip_id: 1042, trip_date: "2026-12-10", net_amount: 42.5, is_paid: false }],
          disputes: [],
        },
      },
      null,
      2
    ),
    errors: [{ status: 403, code: "forbidden", meaning: "Requires driver account or dispatch permission." }],
  },
  {
    id: "v1-driver-disputes",
    method: "POST",
    path: "/api/v1/driver-earnings/disputes",
    title: "Submit Trip Payout Dispute",
    category: "Earnings & Notifications",
    access: "Assigned Driver / Dispatcher",
    description: "Submits a payout discrepancy claim into trip_payout_disputes for review by payroll.",
    headers: JSON_DUAL_MOBILE_HEADERS,
    bodyFields: [
      { name: "tripId", type: "number", required: true, description: "Trip ID being disputed." },
      { name: "reason", type: "string", required: true, description: "Dispute reason." },
      { name: "reportedAmount", type: "number", required: true, description: "Expected payout amount." },
      { name: "details", type: "string | null", description: "Additional mileage/wait notes." },
    ],
    sampleRequestBody: JSON.stringify(
      {
        tripId: 1042,
        reason: "Wait time missing",
        reportedAmount: 58.0,
        details: "Waited 35 minutes at clinic exit",
      },
      null,
      2
    ),
    sampleResponseStatus: 201,
    sampleResponse: JSON.stringify(
      { ok: true, data: { id: 14, trip_id: 1042, status: "open", reported_amount: 58.0 } },
      null,
      2
    ),
    errors: [{ status: 403, code: "forbidden", meaning: "Drivers may only dispute trips assigned to them." }],
  },
  {
    id: "v1-notifications-trip",
    method: "POST",
    path: "/api/v1/notifications/trip",
    title: "Send Trip Push / SMS Notification",
    category: "Earnings & Notifications",
    access: "Dispatch / Admin (any org user or role broadcast); Driver (own trip passenger only)",
    description: "Sends a push to the recipient's device (Firebase Cloud Messaging, from the portal's Firebase service account or through the trips_notifications edge function) and saves a copy in their in-app inbox. Dispatch may target any user in its organization, or broadcast with userId 0 plus userType. A driver may only notify the passenger of a trip assigned to them. Claim, decline and reassign alerts are sent by the portal and need no client call.",
    headers: JSON_DUAL_MOBILE_HEADERS,
    bodyFields: [
      { name: "userId", type: "number", required: true, description: "Target public.users.id." },
      { name: "title", type: "string", required: true, description: "Notification title." },
      { name: "message", type: "string", required: true, description: "Notification body message." },
      { name: "userType", type: "\"driver\" | \"passenger\" | \"desktop\"", description: "Recipient role. Required when userId is 0 (broadcast to every user of that role in the org). Drivers may only use \"passenger\"." },
      { name: "tripId", type: "number | null", description: "Optional linked trip ID." },
    ],
    sampleRequestBody: JSON.stringify(
      {
        userId: 42,
        title: "Pickup Reminder",
        message: "Driver is arriving in 5 minutes",
        userType: "passenger",
        tripId: 1042,
      },
      null,
      2
    ),
    sampleResponseStatus: 200,
    sampleResponse: JSON.stringify({ ok: true, data: { sent: true } }, null, 2),
    errors: [
      { status: 403, code: "forbidden", meaning: "Requires dispatch or driver permission." },
      { status: 502, code: "notification_failed", meaning: "Push is not configured, or FCM rejected the send." },
    ],
  },
  {
    id: "v1-notifications-list",
    method: "GET",
    path: "/api/v1/notifications",
    title: "My Notification Inbox",
    category: "Earnings & Notifications",
    access: "All Org Users (own notifications only)",
    description:
      "The signed-in user's in-app inbox (driver, dispatch or passenger), newest first, with the unread count for a badge. Every push is also saved here, so a missed push or a phone without a push token is still readable. Returns 501 inbox_not_enabled until the notifications migration is applied.",
    headers: DUAL_MOBILE_HEADERS,
    queryParams: [
      { name: "unread", type: "1 | true", description: "Only unread notifications." },
      { name: "limit", type: "number", description: "1 to 100, default 30." },
      { name: "offset", type: "number", description: "Paging offset." },
    ],
    sampleResponseStatus: 200,
    sampleResponse: JSON.stringify(
      {
        ok: true,
        data: {
          items: [
            { id: 52, createdAt: "2026-12-14T09:12:00.000Z", tripId: 1042, title: "New Trip Assigned", message: "Trip T-1042 on Dec 14 at 10:30.", read: false, readAt: null },
          ],
          unreadCount: 1,
          limit: 30,
          offset: 0,
          total: 1,
        },
      },
      null,
      2
    ),
    errors: [{ status: 501, code: "inbox_not_enabled", meaning: "The notifications table is not created yet." }],
  },
  {
    id: "v1-notifications-read",
    method: "POST",
    path: "/api/v1/notifications/read",
    title: "Mark My Notifications Read",
    category: "Earnings & Notifications",
    access: "All Org Users (own notifications only)",
    description: "Marks the given notifications read, or all unread ones. Only the caller's own rows can change, and only read_at.",
    headers: JSON_DUAL_MOBILE_HEADERS,
    bodyFields: [
      { name: "ids", type: "number[]", description: "1 to 200 notification ids. Send this or all, not both." },
      { name: "all", type: "true", description: "Mark every unread notification read." },
    ],
    sampleRequestBody: JSON.stringify({ all: true }, null, 2),
    sampleResponseStatus: 200,
    sampleResponse: JSON.stringify({ ok: true, data: { updated: 3 } }, null, 2),
    errors: [
      { status: 400, code: "invalid_payload", meaning: "Send either ids or all: true." },
      { status: 501, code: "inbox_not_enabled", meaning: "The notifications table is not created yet." },
    ],
  },
  {
    id: "v1-me-notification-preferences-get",
    method: "GET",
    path: "/api/v1/me/notification-preferences",
    title: "My Push Notification Preferences",
    category: "Earnings & Notifications",
    access: "All Org Users (own preferences)",
    description:
      "Every push notification kind for the caller's role (driver, passenger or dispatch) with the organization's rules applied: enabled is false when the admin turned the kind off, locked is true when users may not mute it, and muted is the caller's own choice. Pushes send the kind as data.type, so apps can route a tap. A muted kind still reaches the in-app inbox. available is false until the push preferences migration is applied (defaults then apply).",
    headers: DUAL_MOBILE_HEADERS,
    sampleResponseStatus: 200,
    sampleResponse: JSON.stringify(
      {
        ok: true,
        data: {
          available: true,
          categories: [
            { key: "trip_assigned", label: "Trip assigned", description: "A trip is assigned or reassigned to the driver.", enabled: true, locked: true, muted: false },
            { key: "support", label: "Support replies", description: "The office replied to or closed a support ticket.", enabled: true, locked: false, muted: true },
            { key: "payments", label: "Payments", description: "Trip pay was marked paid, or a payment query was answered.", enabled: false, locked: false, muted: false },
          ],
        },
      },
      null,
      2
    ),
    errors: [{ status: 401, code: "invalid_supabase_token", meaning: "Sign in again." }],
  },
  {
    id: "v1-me-notification-preferences-patch",
    method: "PATCH",
    path: "/api/v1/me/notification-preferences",
    title: "Save My Push Notification Preferences",
    category: "Earnings & Notifications",
    access: "All Org Users (own preferences)",
    description:
      "Replaces the caller's muted notification kinds. Unknown kinds and kinds outside the caller's role are dropped. Locked kinds are still pushed even if listed. Returns the same shape as GET.",
    headers: JSON_DUAL_MOBILE_HEADERS,
    bodyFields: [
      { name: "muted", type: "string[]", required: true, description: "Kinds to mute, e.g. [\"support\", \"payments\"]. Send [] to receive everything." },
    ],
    sampleRequestBody: JSON.stringify({ muted: ["support"] }, null, 2),
    sampleResponseStatus: 200,
    sampleResponse: JSON.stringify(
      { ok: true, data: { available: true, categories: [{ key: "support", label: "Support replies", description: "The office replied to or closed a support ticket.", enabled: true, locked: false, muted: true }] } },
      null,
      2
    ),
    errors: [
      { status: 400, code: "invalid_payload", meaning: "muted must be an array of strings." },
      { status: 501, code: "not_enabled", meaning: "The push preferences migration is not applied yet." },
    ],
  },
  {
    id: "v1-me-password",
    method: "POST",
    path: "/api/v1/me/password",
    title: "Change My Password",
    category: "Auth & Profile",
    access: "All Org Users (own account)",
    description:
      "Sets the signed-in user's password and clears the \"must change password\" flag new driver accounts start with. currentPassword is required unless that flag is set (just signed in with the temporary password); when given it is always verified. The caller's session stays valid.",
    headers: JSON_DUAL_MOBILE_HEADERS,
    bodyFields: [
      { name: "newPassword", type: "string", required: true, description: "The new password; must meet the password policy." },
      { name: "currentPassword", type: "string", description: "The password in use now. Required unless the account must change a temporary password." },
    ],
    sampleRequestBody: JSON.stringify({ currentPassword: "old-secret", newPassword: "new-secret-42" }, null, 2),
    sampleResponseStatus: 200,
    sampleResponse: JSON.stringify({ ok: true, data: { passwordChanged: true, mustChangePassword: false } }, null, 2),
    errors: [
      { status: 400, code: "invalid_payload", meaning: "newPassword is missing." },
      { status: 400, code: "weak_password", meaning: "The new password breaks the password policy." },
      { status: 400, code: "current_password_required", meaning: "currentPassword is needed for this account." },
      { status: 400, code: "wrong_password", meaning: "The current password is not correct." },
      { status: 503, code: "unconfigured", meaning: "Password changes aren't available on this server." },
      { status: 500, code: "update_failed", meaning: "The password couldn't be saved." },
    ],
  },
  {
    id: "v1-me-patch",
    method: "PATCH",
    path: "/api/v1/me",
    title: "Update Current User FCM Token / Signature",
    category: "Auth & Profile",
    access: "All Org Users",
    description: "Updates the authenticated user's push token (fcmToken) and/or PNG signature byte array.",
    headers: JSON_DUAL_MOBILE_HEADERS,
    bodyFields: [
      { name: "fcmToken", type: "string | null", description: "Firebase Cloud Messaging device token." },
      { name: "signature", type: "number[]", description: "PNG signature bytes (0..255)." },
    ],
    sampleRequestBody: JSON.stringify({ fcmToken: "fcm_device_token_here" }, null, 2),
    sampleResponseStatus: 200,
    sampleResponse: JSON.stringify(
      { ok: true, data: { id: 42, fcmToken: "fcm_device_token_here" } },
      null,
      2
    ),
    errors: [{ status: 400, code: "invalid_payload", meaning: "Invalid body fields." }],
  },
  {
    id: "v1-payment-profiles",
    method: "GET",
    path: "/api/v1/payment-profiles",
    title: "List Payment Rate Profiles",
    category: "Earnings & Notifications",
    access: "All Org Users",
    description: "Returns rate cards (payment_profiles) visible to the authenticated user's organization.",
    headers: DUAL_MOBILE_HEADERS,
    sampleResponseStatus: 200,
    sampleResponse: JSON.stringify({ ok: true, data: { items: [] } }, null, 2),
    errors: [{ status: 401, code: "invalid_supabase_token", meaning: "Expired or invalid token." }],
  },
  {
    id: "v1-driver-settlements-get",
    method: "GET",
    path: "/api/v1/driver-earnings/settlements",
    title: "Get Settlement Schedule & Early Requests",
    category: "Earnings & Notifications",
    access: "Driver / Dispatch / Driver Manager",
    description: "Returns the organization's payment_settings schedule and the driver's early_settlement_requests.",
    headers: DUAL_MOBILE_HEADERS,
    queryParams: [{ name: "driverId", type: "number", description: "Optional driver ID for dispatchers." }],
    sampleResponseStatus: 200,
    sampleResponse: JSON.stringify(
      { ok: true, data: { schedule: null, earlySettlementEnabled: true, earlyRequests: [] } },
      null,
      2
    ),
    errors: [{ status: 404, code: "not_found", meaning: "Driver profile missing." }],
  },
  {
    id: "v1-driver-settlements-post",
    method: "POST",
    path: "/api/v1/driver-earnings/settlements",
    title: "Request Early Settlement",
    category: "Earnings & Notifications",
    access: "Driver / Dispatch",
    description: "Creates an early_settlement_requests row for selected trips or week-to-date.",
    headers: JSON_DUAL_MOBILE_HEADERS,
    sampleRequestBody: JSON.stringify(
      { scope: "selected_trips", tripIds: [1042], requestedAmount: 45.5, currency: "USD" },
      null,
      2
    ),
    sampleResponseStatus: 201,
    sampleResponse: JSON.stringify(
      { ok: true, data: { id: 71, status: "requested", requested_amount: 45.5 } },
      null,
      2
    ),
    errors: [
      { status: 409, code: "already_requested", meaning: "Open early request already exists." },
      { status: 501, code: "not_enabled", meaning: "Early settlement table not installed." },
    ],
  },
  {
    id: "v1-support-tickets-get",
    method: "GET",
    path: "/api/v1/support/tickets",
    title: "List Driver Support Tickets",
    category: "Drivers & Telemetry",
    access: "Driver / Dispatch",
    description: "Lists support tickets for the driver or organization.",
    headers: DUAL_MOBILE_HEADERS,
    sampleResponseStatus: 200,
    sampleResponse: JSON.stringify({ ok: true, data: { items: [] } }, null, 2),
    errors: [{ status: 501, code: "not_enabled", meaning: "Support tables not installed." }],
  },
  {
    id: "v1-support-tickets-post",
    method: "POST",
    path: "/api/v1/support/tickets",
    title: "Create Driver Support Ticket",
    category: "Drivers & Telemetry",
    access: "Driver / Dispatch",
    description: "Creates a new support ticket in support_tickets.",
    headers: JSON_DUAL_MOBILE_HEADERS,
    sampleRequestBody: JSON.stringify(
      { category: "payment", subject: "Missing payout", description: "Trip #1042 missing" },
      null,
      2
    ),
    sampleResponseStatus: 201,
    sampleResponse: JSON.stringify({ ok: true, data: { id: 1201, status: "open" } }, null, 2),
    errors: [{ status: 501, code: "not_enabled", meaning: "Support tables not installed." }],
  },
  {
    id: "v1-support-ticket-patch",
    method: "PATCH",
    path: "/api/v1/support/tickets/:id",
    title: "Update Support Ticket Status",
    category: "Drivers & Telemetry",
    access: "Driver / Dispatch",
    description: "Updates a support ticket status (drivers may set replied or closed).",
    headers: JSON_DUAL_MOBILE_HEADERS,
    pathParams: [{ name: "id", type: "number", required: true, description: "Support ticket ID." }],
    sampleRequestBody: JSON.stringify({ status: "closed" }, null, 2),
    sampleResponseStatus: 200,
    sampleResponse: JSON.stringify({ ok: true, data: { id: 1201, status: "closed" } }, null, 2),
    errors: [{ status: 404, code: "not_found", meaning: "Ticket not found." }],
  },
  {
    id: "v1-support-ticket-messages",
    method: "GET",
    path: "/api/v1/support/tickets/:id/messages",
    title: "List / Post Support Ticket Messages",
    category: "Drivers & Telemetry",
    access: "Driver / Dispatch",
    description: "Reads or posts messages in a support ticket conversation thread.",
    headers: JSON_DUAL_MOBILE_HEADERS,
    pathParams: [{ name: "id", type: "number", required: true, description: "Support ticket ID." }],
    sampleRequestBody: JSON.stringify({ body: "Confirmed last 4 digits." }, null, 2),
    sampleResponseStatus: 200,
    sampleResponse: JSON.stringify({ ok: true, data: { items: [] } }, null, 2),
    errors: [{ status: 404, code: "not_found", meaning: "Ticket not found." }],
  },
  {
    id: "v1-driver-profile-requests",
    method: "GET",
    path: "/api/v1/drivers/profile-requests",
    title: "List / Submit Driver Profile Change Requests",
    category: "Drivers & Telemetry",
    access: "Driver / Dispatch",
    description: "Reads or submits pending driver profile field change requests.",
    headers: JSON_DUAL_MOBILE_HEADERS,
    sampleRequestBody: JSON.stringify(
      { field: "blood_group", currentValue: "O+", requestedValue: "O-", reason: "Correction" },
      null,
      2
    ),
    sampleResponseStatus: 200,
    sampleResponse: JSON.stringify({ ok: true, data: { items: [] } }, null, 2),
    errors: [{ status: 409, code: "already_pending", meaning: "Pending request exists for this field." }],
  },
  {
    id: "v1-driver-documents-get",
    method: "GET",
    path: "/api/v1/drivers/documents",
    title: "Get Driver Document Review Statuses",
    category: "Drivers & Telemetry",
    access: "Driver (Self) / Driver Manager",
    description:
      "Returns the review status of every document kind (profile_photo, driving_licence, national_id, vehicle_registration) and the driver's saved vehicle details. Drivers are automatically scoped to their own record; managers pass ?driverId=<n>. Returns 501 not_enabled until the driver_documents table migration has been run.",
    headers: DUAL_MOBILE_HEADERS,
    queryParams: [
      {
        name: "driverId",
        type: "number",
        description: "Manager / dispatcher only: target driver ID.",
        example: "19",
      },
    ],
    sampleResponseStatus: 200,
    sampleResponse: JSON.stringify(
      {
        ok: true,
        data: {
          reviews: {
            profile_photo: {
              id: 1,
              kind: "profile_photo",
              storage_path: "orgs/3/drivers/19/profile_photo_1734567890.png",
              review_status: "verified",
              review_note: null,
              updated_at: "2026-12-10T09:00:00.000Z",
            },
            driving_licence: {
              id: 2,
              kind: "driving_licence",
              storage_path: "orgs/3/drivers/19/driving_licence_1734567900.png",
              review_status: "submitted",
              review_note: null,
              updated_at: "2026-12-10T09:05:00.000Z",
            },
            national_id: null,
            vehicle_registration: null,
          },
          vehicle: null,
        },
      },
      null,
      2
    ),
    errors: [
      { status: 404, code: "not_found", meaning: "Driver profile not found for the authenticated account." },
      { status: 501, code: "not_enabled", meaning: "driver_documents table not yet migrated." },
    ],
  },
  {
    id: "v1-driver-documents-post",
    method: "POST",
    path: "/api/v1/drivers/documents",
    title: "Upload Driver Document Image",
    category: "Drivers & Telemetry",
    access: "Driver (Self) / Driver Manager",
    description:
      "Uploads a base64-encoded PNG for one document kind, stores the file in the driver-documents Supabase Storage bucket, and upserts the review record (status → submitted). Locked documents (verified or change_requested) are rejected with 409. Maximum image size is 5 MB.",
    headers: JSON_DUAL_MOBILE_HEADERS,
    bodyFields: [
      {
        name: "kind",
        type: "\"profile_photo\" | \"driving_licence\" | \"national_id\" | \"vehicle_registration\"",
        required: true,
        description: "Document type being uploaded.",
      },
      {
        name: "pngBase64",
        type: "string",
        required: true,
        description: "Base64-encoded PNG image (no data URI prefix).",
      },
      {
        name: "driverId",
        type: "number",
        description: "Manager / dispatcher only: target driver ID. Drivers are locked to their own ID.",
      },
    ],
    sampleRequestBody: JSON.stringify(
      {
        kind: "profile_photo",
        pngBase64: "iVBORw0KGgo=",
      },
      null,
      2
    ),
    sampleResponseStatus: 201,
    sampleResponse: JSON.stringify(
      {
        ok: true,
        data: {
          id: 1,
          kind: "profile_photo",
          storage_path: "orgs/3/drivers/19/profile_photo_1734567890.png",
          review_status: "submitted",
          created_at: "2026-12-10T09:00:00.000Z",
          updated_at: "2026-12-10T09:00:00.000Z",
        },
      },
      null,
      2
    ),
    errors: [
      { status: 400, code: "invalid_payload", meaning: "Missing or empty pngBase64, or invalid kind." },
      { status: 400, code: "payload_too_large", meaning: "Image exceeds 5 MB limit." },
      { status: 400, code: "storage_error", meaning: "Supabase Storage upload failed." },
      { status: 403, code: "forbidden", meaning: "Driver attempted to upload for a different driver." },
      { status: 409, code: "document_locked", meaning: "Document is verified or change-requested; submit a change request first." },
      { status: 501, code: "not_enabled", meaning: "driver_documents table not yet migrated." },
    ],
  },
  {
    id: "v1-driver-documents-change-request",
    method: "POST",
    path: "/api/v1/drivers/documents/change-request",
    title: "Request Change on Verified Document",
    category: "Drivers & Telemetry",
    access: "Driver (Self) / Driver Manager",
    description:
      "Submits a change request for a verified (locked) document. Sets review_status to change_requested so the driver can upload a new version once an admin approves. Only verified documents accept change requests; submitted documents can be replaced by uploading directly.",
    headers: JSON_DUAL_MOBILE_HEADERS,
    bodyFields: [
      {
        name: "kind",
        type: "\"profile_photo\" | \"driving_licence\" | \"national_id\" | \"vehicle_registration\"",
        required: true,
        description: "Document kind to request the change on.",
      },
      {
        name: "reason",
        type: "string",
        required: true,
        description: "Driver's stated reason for the change (1–500 chars).",
      },
      {
        name: "driverId",
        type: "number",
        description: "Manager / dispatcher only: target driver ID.",
      },
    ],
    sampleRequestBody: JSON.stringify(
      {
        kind: "driving_licence",
        reason: "Renewed licence — expiry date updated",
      },
      null,
      2
    ),
    sampleResponseStatus: 200,
    sampleResponse: JSON.stringify(
      {
        ok: true,
        data: {
          id: 2,
          kind: "driving_licence",
          review_status: "change_requested",
          review_note: "Renewed licence — expiry date updated",
          updated_at: "2026-12-10T10:00:00.000Z",
        },
      },
      null,
      2
    ),
    errors: [
      { status: 400, code: "invalid_payload", meaning: "Missing kind or reason." },
      { status: 404, code: "not_found", meaning: "No document on file for this kind." },
      { status: 409, code: "not_verified", meaning: "Document is not in verified status; change requests only apply to verified docs." },
      { status: 501, code: "not_enabled", meaning: "driver_documents table not yet migrated." },
    ],
  },
  {
    id: "v1-drivers-password-reset",
    method: "POST",
    path: "/api/v1/drivers/password-reset",
    title: "Driver Forgot Password: Send Code",
    category: "Auth & Profile",
    access: "API Key Only",
    description:
      "Step 1 of the driver app's Forgot password. Sends a verification code (Supabase recovery OTP) only when the email belongs to an active driver account, so the app never promises an email that won't come. The app then verifies the code with Supabase Auth (verifyOtp, type recovery) and sets the new password (updateUser).",
    headers: [
      {
        name: "x-api-key",
        required: true,
        valuePlaceholder: "<YOUR_PORTAL_REST_API_KEY>",
        description: "The driver is not signed in, so no Supabase session token is needed.",
      },
      { name: "Content-Type", required: true, valuePlaceholder: "application/json", description: "JSON body." },
    ],
    bodyFields: [{ name: "email", type: "string", required: true, description: "The driver's sign-in email (trimmed and lower-cased)." }],
    sampleRequestBody: JSON.stringify({ email: "driver@example.com" }, null, 2),
    sampleResponseStatus: 200,
    sampleResponse: JSON.stringify({ ok: true, data: { sent: true } }, null, 2),
    errors: [
      { status: 400, code: "invalid_payload", meaning: "Not a valid email address." },
      { status: 404, code: "no_account", meaning: "No active driver account uses this email; nothing was sent." },
      { status: 429, code: "rate_limited", meaning: "A code was sent less than a minute ago." },
      { status: 502, code: "failed", meaning: "The email could not be checked or sent; try again." },
    ],
  },
  {
    id: "v1-driver-vehicle-details-get",
    method: "GET",
    path: "/api/v1/drivers/vehicle-details",
    title: "Get Driver Vehicle Details",
    category: "Drivers & Telemetry",
    access: "Driver (Self) / Driver Manager",
    description:
      "Returns the driver's saved vehicle paperwork (registration number, engine number, model, insurance). Returns vehicle: null when none has been submitted yet.",
    headers: DUAL_MOBILE_HEADERS,
    queryParams: [
      {
        name: "driverId",
        type: "number",
        description: "Manager / dispatcher only: target driver ID.",
        example: "19",
      },
    ],
    sampleResponseStatus: 200,
    sampleResponse: JSON.stringify(
      {
        ok: true,
        data: {
          vehicle: {
            id: 5,
            registration_number: "MH01AB1234",
            engine_number: "ENG98765",
            model: "Maruti Swift",
            insurance_policy_number: "POL-2026-98765",
            insurer: "HDFC ERGO",
            insurance_expiry: "2027-06-30",
            review_status: "submitted",
            review_note: null,
            updated_at: "2026-12-10T09:10:00.000Z",
          },
        },
      },
      null,
      2
    ),
    errors: [
      { status: 501, code: "not_enabled", meaning: "driver_vehicle_details table not yet migrated." },
    ],
  },
  {
    id: "v1-driver-vehicle-details-post",
    method: "POST",
    path: "/api/v1/drivers/vehicle-details",
    title: "Save Driver Vehicle Details",
    category: "Drivers & Telemetry",
    access: "Driver (Self) / Driver Manager",
    description:
      "Creates or replaces the driver's vehicle paperwork and sets review_status to submitted. Locked records (verified or change_requested) return 409; submit a change request first. registrationNumber, engineNumber, model, and insurancePolicyNumber are required.",
    headers: JSON_DUAL_MOBILE_HEADERS,
    bodyFields: [
      { name: "registrationNumber", type: "string", required: true, description: "Vehicle registration / RC number." },
      { name: "engineNumber", type: "string", required: true, description: "Engine number from RC book." },
      { name: "model", type: "string", required: true, description: "Vehicle make and model." },
      { name: "insurancePolicyNumber", type: "string", required: true, description: "Active insurance policy number." },
      { name: "insurer", type: "string | null", description: "Insurance provider name." },
      { name: "insuranceExpiry", type: "YYYY-MM-DD | null", description: "Insurance expiry date." },
      { name: "driverId", type: "number", description: "Manager / dispatcher only: target driver ID." },
    ],
    sampleRequestBody: JSON.stringify(
      {
        registrationNumber: "MH01AB1234",
        engineNumber: "ENG98765",
        model: "Maruti Swift",
        insurancePolicyNumber: "POL-2026-98765",
        insurer: "HDFC ERGO",
        insuranceExpiry: "2027-06-30",
      },
      null,
      2
    ),
    sampleResponseStatus: 201,
    sampleResponse: JSON.stringify(
      {
        ok: true,
        data: {
          id: 5,
          registration_number: "MH01AB1234",
          engine_number: "ENG98765",
          model: "Maruti Swift",
          insurance_policy_number: "POL-2026-98765",
          insurer: "HDFC ERGO",
          insurance_expiry: "2027-06-30",
          review_status: "submitted",
          updated_at: "2026-12-10T09:10:00.000Z",
        },
      },
      null,
      2
    ),
    errors: [
      { status: 400, code: "invalid_payload", meaning: "One or more required fields are missing or invalid." },
      { status: 403, code: "forbidden", meaning: "Driver attempted to save details for another driver." },
      { status: 409, code: "vehicle_details_locked", meaning: "Vehicle details are verified or change-requested; submit a change request first." },
      { status: 501, code: "not_enabled", meaning: "driver_vehicle_details table not yet migrated." },
    ],
  },
  {
    id: "v1-driver-vehicle-change-request",
    method: "POST",
    path: "/api/v1/drivers/vehicle-details/change-request",
    title: "Request Change on Verified Vehicle Details",
    category: "Drivers & Telemetry",
    access: "Driver (Self) / Driver Manager",
    description:
      "Submits a change request for verified vehicle details. Sets review_status to change_requested so the driver can re-submit paperwork once an admin approves.",
    headers: JSON_DUAL_MOBILE_HEADERS,
    bodyFields: [
      {
        name: "reason",
        type: "string",
        required: true,
        description: "Driver's reason for requesting the change (1–500 chars).",
      },
      {
        name: "driverId",
        type: "number",
        description: "Manager / dispatcher only: target driver ID.",
      },
    ],
    sampleRequestBody: JSON.stringify(
      { reason: "Switched to new vehicle after fleet reassignment" },
      null,
      2
    ),
    sampleResponseStatus: 200,
    sampleResponse: JSON.stringify(
      {
        ok: true,
        data: {
          id: 5,
          review_status: "change_requested",
          review_note: "Switched to new vehicle after fleet reassignment",
          updated_at: "2026-12-10T10:05:00.000Z",
        },
      },
      null,
      2
    ),
    errors: [
      { status: 400, code: "invalid_payload", meaning: "Missing or empty reason." },
      { status: 404, code: "not_found", meaning: "No vehicle details on file." },
      { status: 409, code: "not_verified", meaning: "Vehicle details are not in verified status." },
      { status: 501, code: "not_enabled", meaning: "driver_vehicle_details table not yet migrated." },
    ],
  },
  {
    id: "v1-storage-document-url",
    method: "POST",
    path: "/api/v1/storage/document-url",
    title: "Get Signed URL for Driver Document Image",
    category: "Drivers & Telemetry",
    access: "Driver (Self) / Driver Manager",
    description:
      "Generates a 1-hour signed URL for a private driver document image stored in the driver-documents bucket. The path must be under orgs/<orgId>/drivers/ — enforced server-side.",
    headers: JSON_DUAL_MOBILE_HEADERS,
    bodyFields: [
      { name: "path", type: "string", required: true, description: "Storage path returned in the driver_documents row (e.g. orgs/3/drivers/19/profile_photo_123.png)." },
    ],
    sampleRequestBody: JSON.stringify({ path: "orgs/3/drivers/19/profile_photo_1734567890.png" }, null, 2),
    sampleResponseStatus: 200,
    sampleResponse: JSON.stringify(
      { ok: true, data: { signedUrl: "https://…supabase.co/storage/v1/object/sign/driver-documents/orgs/…", expiresIn: 3600 } },
      null,
      2
    ),
    errors: [
      { status: 400, code: "storage_error", meaning: "Supabase Storage error (e.g. file not found)." },
      { status: 403, code: "forbidden", meaning: "Path is outside the caller's organization." },
    ],
  },
  {
    id: "v1-storage-signatures",
    method: "POST",
    path: "/api/v1/storage/signatures",
    title: "Upload Trip Signature Image",
    category: "Trips & Dispatch",
    access: "Dispatch, or the assigned driver (path must be trip_<tripId>_*.png)",
    description: "Uploads a base64-encoded PNG signature image to the Supabase signatures bucket.",
    headers: JSON_DUAL_MOBILE_HEADERS,
    sampleRequestBody: JSON.stringify({ path: "trip_1042_appt.png", pngBase64: "iVBORw0KGgo=" }, null, 2),
    sampleResponseStatus: 201,
    sampleResponse: JSON.stringify({ ok: true, data: { path: "trip_1042_appt.png" } }, null, 2),
    errors: [{ status: 400, code: "invalid_payload", meaning: "Invalid path or empty image." }],
  },
  {
    id: "v1-maps-geocode",
    method: "GET",
    path: "/api/v1/maps/geocode",
    title: "Forward Geocode Address (Ola Maps)",
    category: "Ola Maps (REST v1)",
    access: "All Org Users",
    description: "Converts a street address string into coordinates and structured address components via server-side Ola Maps credentials.",
    headers: DUAL_MOBILE_HEADERS,
    queryParams: [
      { name: "address", type: "string", required: true, description: "Address text (min 2 characters)." },
      { name: "language", type: "string", description: "Optional BCP-47 language tag (default \"en\")." },
    ],
    sampleResponseStatus: 200,
    sampleResponse: JSON.stringify(
      {
        ok: true,
        data: {
          results: [
            {
              placeId: "ola-platform:...",
              formattedAddress: "120 Oak St, Columbus, OH 43215",
              lat: 39.9612,
              lon: -82.9988,
              street: "120 Oak St",
              city: "Columbus",
              state: "OH",
              zipcode: "43215",
            },
          ],
        },
      },
      null,
      2
    ),
    errors: [
      { status: 502, code: "ola_maps_error", meaning: "Upstream Ola Maps error." },
      { status: 503, code: "ola_maps_unconfigured", meaning: "Missing server Ola Maps credentials." },
    ],
  },
  {
    id: "v1-maps-reverse",
    method: "GET",
    path: "/api/v1/maps/reverse-geocode",
    title: "Reverse Geocode Coordinates (Ola Maps)",
    category: "Ola Maps (REST v1)",
    access: "All Org Users",
    description: "Converts latitude and longitude into human-readable address results.",
    headers: DUAL_MOBILE_HEADERS,
    queryParams: [
      { name: "lat", type: "number", required: true, description: "Latitude.", example: "12.9716" },
      { name: "lon", type: "number", required: true, description: "Longitude (lng alias accepted).", example: "77.5946" },
      { name: "language", type: "string", description: "Optional language tag." },
    ],
    sampleResponseStatus: 200,
    sampleResponse: JSON.stringify(
      {
        ok: true,
        data: {
          results: [
            {
              placeId: "ola-platform:...",
              formattedAddress: "MG Road, Bengaluru, Karnataka 560001",
              lat: 12.9716,
              lon: 77.5946,
            },
          ],
        },
      },
      null,
      2
    ),
    errors: [{ status: 400, code: "invalid_request", meaning: "Missing or non-numeric lat/lon." }],
  },
  {
    id: "v1-maps-autocomplete",
    method: "GET",
    path: "/api/v1/maps/autocomplete",
    title: "Place Autocomplete (Ola Maps)",
    category: "Ola Maps (REST v1)",
    access: "All Org Users",
    description: "Returns address suggestions with optional location bias radius.",
    headers: DUAL_MOBILE_HEADERS,
    queryParams: [
      { name: "input", type: "string", required: true, description: "Partial address / query text." },
      { name: "lat", type: "number", description: "Optional bias latitude." },
      { name: "lon", type: "number", description: "Optional bias longitude (lng alias accepted)." },
      { name: "radius", type: "number", description: "Optional bias radius in meters." },
    ],
    sampleResponseStatus: 200,
    sampleResponse: JSON.stringify(
      {
        ok: true,
        data: {
          predictions: [
            {
              placeId: "ola-platform:...",
              description: "Kempegowda International Airport, Bengaluru",
              mainText: "Kempegowda International Airport",
              secondaryText: "Bengaluru, Karnataka",
            },
          ],
        },
      },
      null,
      2
    ),
    errors: [{ status: 400, code: "invalid_request", meaning: "Missing input parameter." }],
  },
  {
    id: "v1-maps-directions-get",
    method: "GET",
    path: "/api/v1/maps/directions",
    title: "Route Directions (GET / POST)",
    category: "Ola Maps (REST v1)",
    access: "All Org Users",
    description:
      "Computes turn-by-turn decoded route coordinates, distance (meters & miles), duration (seconds & minutes), and encoded polyline. Supports both simple GET query params and advanced POST bodies with waypoints/mode.",
    headers: JSON_DUAL_MOBILE_HEADERS,
    queryParams: [
      { name: "originLat", type: "number", required: true, description: "GET only: start latitude." },
      { name: "originLon", type: "number", required: true, description: "GET only: start longitude." },
      { name: "destLat", type: "number", required: true, description: "GET only: destination latitude." },
      { name: "destLon", type: "number", required: true, description: "GET only: destination longitude." },
    ],
    sampleRequestBody: JSON.stringify(
      {
        origin: { lat: 12.9716, lon: 77.5946 },
        destination: { lat: 12.9352, lon: 77.6245 },
        waypoints: [{ lat: 12.9592, lon: 77.6101 }],
        mode: "driving",
      },
      null,
      2
    ),
    sampleResponseStatus: 200,
    sampleResponse: JSON.stringify(
      {
        ok: true,
        data: {
          route: {
            points: [
              { lat: 12.9716, lon: 77.5946 },
              { lat: 12.9352, lon: 77.6245 },
            ],
            distanceMeters: 6750,
            distanceMiles: 4.19,
            durationSeconds: 720,
            durationMinutes: 12,
            polyline: "w~umA...",
          },
        },
      },
      null,
      2
    ),
    errors: [{ status: 400, code: "invalid_request", meaning: "Invalid coordinates." }],
  },
  {
    id: "v1-maps-matrix",
    method: "POST",
    path: "/api/v1/maps/distance-matrix",
    title: "Distance & ETA Matrix (Ola Maps)",
    category: "Ola Maps (REST v1)",
    access: "All Org Users",
    description: "Computes travel distances and ETAs between up to 25 origins and 25 destinations.",
    headers: JSON_DUAL_MOBILE_HEADERS,
    sampleRequestBody: JSON.stringify(
      {
        origins: [{ lat: 12.9716, lon: 77.5946 }],
        destinations: [
          { lat: 12.9352, lon: 77.6245 },
          { lat: 12.9982, lon: 77.592 },
        ],
        basic: true,
      },
      null,
      2
    ),
    sampleResponseStatus: 200,
    sampleResponse: JSON.stringify(
      {
        ok: true,
        data: {
          matrix: {
            rows: [
              [
                { distanceMeters: 6750, distanceMiles: 4.19, durationSeconds: 720, durationMinutes: 12, status: "OK" },
                { distanceMeters: 4100, distanceMiles: 2.55, durationSeconds: 480, durationMinutes: 8, status: "OK" },
              ],
            ],
          },
        },
      },
      null,
      2
    ),
    errors: [{ status: 400, code: "invalid_payload", meaning: "Requires 1–25 origins and 1–25 destinations." }],
  },
  {
    id: "internal-maps-style",
    method: "GET",
    path: "/api/maps/style",
    title: "Web Portal MapLibre Vector Style Proxy",
    category: "Web Portal Maps Proxy",
    access: "Web Cookie Session",
    description:
      "Server-side Ola Maps style.json proxy for the web dashboard. Strips invalid 3d_model_data layer and rewrites tile/sprite/font URLs via /api/maps/tile so credentials never reach the browser.",
    headers: WEB_COOKIE_HEADERS,
    queryParams: [{ name: "theme", type: "\"dark\" | \"light\"", description: "Selects dark or light map theme." }],
    sampleResponseStatus: 200,
    sampleResponse: JSON.stringify(
      {
        version: 8,
        name: "Default Dark Standard",
        sources: {
          openmaptiles: {
            type: "vector",
            url: "https://<portal-origin>/api/maps/tile?target=...",
          },
        },
      },
      null,
      2
    ),
    errors: [{ status: 401, code: "unauthorized", meaning: "Browser Supabase session required." }],
  },
  {
    id: "internal-maps-tile",
    method: "GET",
    path: "/api/maps/tile",
    title: "Web Portal Map Tile / Asset Proxy",
    category: "Web Portal Maps Proxy",
    access: "Web Cookie Session",
    description:
      "Proxies upstream Ola Maps TileJSON, .pbf vector tiles, sprites, and fonts (or Stadia fallback tiles) server-side.",
    headers: WEB_COOKIE_HEADERS,
    queryParams: [
      { name: "target", type: "url", description: "Encoded https://api.olamaps.io/... resource URL." },
    ],
    sampleResponseStatus: 200,
    sampleResponse: "// Binary .pbf vector tile, .png sprite, or rewritten TileJSON manifest",
    errors: [{ status: 400, code: "invalid_target", meaning: "Target origin not on allowed upstream host." }],
  },
  {
    id: "edge-create-user",
    method: "EDGE",
    path: "<SUPABASE_URL>/functions/v1/create_user",
    title: "Provision User Account (Supabase Edge Function)",
    category: "Supabase Edge Functions",
    access: "Server Edge Function",
    description:
      "Invoked from server actions to provision a Supabase Auth account, public.users row, and role table entry (drivers, passengers, or desktop).",
    headers: [
      {
        name: "Authorization",
        required: true,
        valuePlaceholder: "Bearer <SUPABASE_SESSION_OR_ANON_JWT>",
        description: "Supabase client bearer token.",
      },
    ],
    sampleRequestBody: JSON.stringify(
      {
        userData: {
          org_id: 3,
          name: "Sam Patel",
          email: "sam@example.com",
          mobile: "+16145550177",
          user_type: "driver",
        },
        driversTable: {
          org_id: 3,
          license_no: "OH-998120",
        },
      },
      null,
      2
    ),
    sampleResponseStatus: 200,
    sampleResponse: JSON.stringify({ ok: true, id: 45 }, null, 2),
    errors: [{ status: 400, code: "edge_error", meaning: "Email/mobile conflict or missing required fields." }],
  },
  {
    id: "edge-trips-notifications",
    method: "EDGE",
    path: "<SUPABASE_URL>/functions/v1/trips_notifications",
    title: "Dispatch Trip Notification (Supabase Edge Function)",
    category: "Supabase Edge Functions",
    access: "Server Edge Function",
    description:
      "Triggers Firebase push / Twilio SMS alerts to drivers or passengers upon trip assignment or updates.",
    headers: [
      {
        name: "Authorization",
        required: true,
        valuePlaceholder: "Bearer <SUPABASE_ANON_KEY>",
        description: "Supabase project anon bearer header (configured via NOTIFICATION_URL).",
      },
    ],
    sampleRequestBody: JSON.stringify(
      {
        userId: 42,
        title: "Trip Assigned",
        message: "Trip #BP-839210 assigned for 09:30 AM",
        tripId: 1042,
        userType: "driver",
        orgId: 3,
      },
      null,
      2
    ),
    sampleResponseStatus: 200,
    sampleResponse: JSON.stringify({ ok: true }, null, 2),
    errors: [{ status: 500, code: "notification_error", meaning: "Upstream push/SMS delivery failure." }],
  },
  {
    id: "internal-maps-geocode",
    method: "GET",
    path: "/api/maps/geocode",
    title: "Web Portal Geocode Proxy",
    category: "Web Portal Maps Proxy",
    access: "Web Cookie Session",
    description: "Forward geocoding for the web dashboard (address to coordinates). Mobile apps use /api/v1/maps/geocode.",
    headers: WEB_COOKIE_HEADERS,
    queryParams: [
      { name: "address", type: "string", required: true, description: "Free-text address." },
      { name: "language", type: "string", description: "Result language, default en." },
    ],
    sampleResponseStatus: 200,
    sampleResponse: JSON.stringify({ ok: true, data: { results: [] } }, null, 2),
    errors: [{ status: 401, code: "unauthorized", meaning: "Browser Supabase session required." }],
  },
  {
    id: "internal-maps-reverse-geocode",
    method: "GET",
    path: "/api/maps/reverse-geocode",
    title: "Web Portal Reverse Geocode Proxy",
    category: "Web Portal Maps Proxy",
    access: "Web Cookie Session",
    description: "Coordinates to address for the web dashboard. Mobile apps use /api/v1/maps/reverse-geocode.",
    headers: WEB_COOKIE_HEADERS,
    queryParams: [
      { name: "lat", type: "number", required: true, description: "Latitude." },
      { name: "lng", type: "number", required: true, description: "Longitude (lon is also accepted)." },
    ],
    sampleResponseStatus: 200,
    sampleResponse: JSON.stringify({ ok: true, data: { results: [] } }, null, 2),
    errors: [{ status: 401, code: "unauthorized", meaning: "Browser Supabase session required." }],
  },
  {
    id: "internal-maps-autocomplete",
    method: "GET",
    path: "/api/maps/autocomplete",
    title: "Web Portal Place Autocomplete Proxy",
    category: "Web Portal Maps Proxy",
    access: "Web Cookie Session",
    description: "Place suggestions for address inputs in the web dashboard. Mobile apps use /api/v1/maps/autocomplete.",
    headers: WEB_COOKIE_HEADERS,
    queryParams: [{ name: "input", type: "string", required: true, description: "Partial address text." }],
    sampleResponseStatus: 200,
    sampleResponse: JSON.stringify({ ok: true, data: { predictions: [] } }, null, 2),
    errors: [{ status: 401, code: "unauthorized", meaning: "Browser Supabase session required." }],
  },
  {
    id: "internal-maps-directions",
    method: "GET",
    path: "/api/maps/directions",
    title: "Web Portal Directions Proxy",
    category: "Web Portal Maps Proxy",
    access: "Web Cookie Session",
    description: "Route distance, duration and geometry between two points for the web dashboard. Mobile apps use /api/v1/maps/directions.",
    headers: WEB_COOKIE_HEADERS,
    queryParams: [
      { name: "originLat", type: "number", required: true, description: "Origin latitude." },
      { name: "originLon", type: "number", required: true, description: "Origin longitude (originLng also accepted)." },
      { name: "destLat", type: "number", required: true, description: "Destination latitude." },
      { name: "destLon", type: "number", required: true, description: "Destination longitude (destLng also accepted)." },
    ],
    sampleResponseStatus: 200,
    sampleResponse: JSON.stringify({ ok: true, data: { routes: [] } }, null, 2),
    errors: [{ status: 401, code: "unauthorized", meaning: "Browser Supabase session required." }],
  },
  {
    id: "admin-db-query-databases",
    method: "GET",
    path: "/api/admin/database-query/databases",
    title: "Database Query: List Databases",
    category: "Admin Tools",
    access: "Portal Database-Query Admin (web session, same origin)",
    description: "Lists databases available to the read-only database query tool.",
    headers: WEB_COOKIE_HEADERS,
    sampleResponseStatus: 200,
    sampleResponse: JSON.stringify({ databases: ["postgres"] }, null, 2),
    errors: [{ status: 403, code: "forbidden", meaning: "Not a database-query admin." }],
  },
  {
    id: "admin-db-query-tables",
    method: "GET",
    path: "/api/admin/database-query/tables",
    title: "Database Query: List Tables",
    category: "Admin Tools",
    access: "Portal Database-Query Admin (web session, same origin)",
    description: "Lists tables in one database for the read-only query tool.",
    headers: WEB_COOKIE_HEADERS,
    queryParams: [{ name: "database", type: "string", required: true, description: "Database name." }],
    sampleResponseStatus: 200,
    sampleResponse: JSON.stringify({ tables: [] }, null, 2),
    errors: [{ status: 403, code: "forbidden", meaning: "Not a database-query admin." }],
  },
  {
    id: "admin-db-query-columns",
    method: "GET",
    path: "/api/admin/database-query/columns",
    title: "Database Query: List Columns",
    category: "Admin Tools",
    access: "Portal Database-Query Admin (web session, same origin)",
    description: "Lists columns of one table for the read-only query tool.",
    headers: WEB_COOKIE_HEADERS,
    queryParams: [
      { name: "database", type: "string", required: true, description: "Database name." },
      { name: "schema", type: "string", required: true, description: "Schema name." },
      { name: "table", type: "string", required: true, description: "Table name." },
    ],
    sampleResponseStatus: 200,
    sampleResponse: JSON.stringify({ columns: [] }, null, 2),
    errors: [{ status: 400, code: "invalid_request", meaning: "database, schema and table are required." }],
  },
  {
    id: "admin-db-query-dispatch",
    method: "POST",
    path: "/api/admin/database-query/dispatch",
    title: "Database Query: Run Read-Only Selection",
    category: "Admin Tools",
    access: "Portal Database-Query Admin (web session, same origin)",
    description: "Dispatches a read-only SELECT of chosen columns (max 100 columns and 100 rows) through the GitHub App workflow.",
    headers: [...WEB_COOKIE_HEADERS, { name: "Content-Type", required: true, valuePlaceholder: "application/json", description: "JSON payload media type." }],
    bodyFields: [
      { name: "database", type: "string", required: true, description: "Database name." },
      { name: "schema", type: "string", required: true, description: "Schema name." },
      { name: "table", type: "string", required: true, description: "Table name." },
      { name: "columns", type: "string[]", required: true, description: "1 to 100 unique column names." },
      { name: "limit", type: "number", required: true, description: "Rows to return, 1 to 100." },
    ],
    sampleRequestBody: JSON.stringify({ database: "postgres", schema: "public", table: "trips", columns: ["id", "trip_status"], limit: 20 }, null, 2),
    sampleResponseStatus: 200,
    sampleResponse: JSON.stringify({ dispatched: true }, null, 2),
    errors: [
      { status: 400, code: "invalid_payload", meaning: "Invalid selection." },
      { status: 403, code: "forbidden", meaning: "Cross-origin request or not a database-query admin." },
    ],
  },
  {
    id: "edge-send-sms",
    method: "EDGE",
    path: "<SUPABASE_URL>/functions/v1/send_sms",
    title: "Send SMS (Supabase Edge Function)",
    category: "Supabase Edge Functions",
    access: "Server Edge Function",
    description: "Sends an SMS verification message to a phone number.",
    headers: [{ name: "Authorization", required: true, valuePlaceholder: "Bearer <SUPABASE_ANON_KEY>", description: "Supabase project anon bearer header." }],
    bodyFields: [{ name: "phone", type: "string", required: true, description: "Destination phone number." }],
    sampleRequestBody: JSON.stringify({ phone: "+16145550177" }, null, 2),
    sampleResponseStatus: 200,
    sampleResponse: JSON.stringify({ sent: true }, null, 2),
    errors: [
      { status: 400, code: "phone_required", meaning: "phone is missing or empty." },
      { status: 502, code: "sms_failed", meaning: "Upstream SMS provider failure." },
    ],
  },
  {
    id: "edge-create-login-entry",
    method: "EDGE",
    path: "<SUPABASE_URL>/functions/v1/create_login_entry",
    title: "Record Login History (Supabase Edge Function)",
    category: "Supabase Edge Functions",
    access: "Server Edge Function",
    description: "Inserts a login_history row with the caller's IP (x-forwarded-for) and optional location.",
    headers: [{ name: "Authorization", required: true, valuePlaceholder: "Bearer <SUPABASE_ANON_KEY>", description: "Supabase project anon bearer header." }],
    bodyFields: [
      { name: "userId", type: "number", required: true, description: "public.users.id of the user who logged in." },
      { name: "orgId", type: "number", required: true, description: "Organization id." },
      { name: "latLon", type: "string", description: "Optional \"lat,lon\" location." },
    ],
    sampleRequestBody: JSON.stringify({ userId: 42, orgId: 3, latLon: "39.96,-82.99" }, null, 2),
    sampleResponseStatus: 200,
    sampleResponse: JSON.stringify({ status: 201 }, null, 2),
    errors: [{ status: 500, code: "insert_failed", meaning: "login_history insert failed." }],
  },
  {
    id: "edge-super-responder",
    method: "EDGE",
    path: "<SUPABASE_URL>/functions/v1/super-responder",
    title: "Address Geocode (Supabase Edge Function)",
    category: "Supabase Edge Functions",
    access: "Server Edge Function",
    description: "Legacy address geocoder (geocode.maps.co). Prefer /api/v1/maps/geocode for new clients.",
    headers: [{ name: "Authorization", required: true, valuePlaceholder: "Bearer <SUPABASE_ANON_KEY>", description: "Supabase project anon bearer header." }],
    bodyFields: [{ name: "address", type: "string", required: true, description: "Address to geocode." }],
    sampleRequestBody: JSON.stringify({ address: "1600 Amphitheatre Parkway, Mountain View, CA" }, null, 2),
    sampleResponseStatus: 200,
    sampleResponse: JSON.stringify([{ lat: "37.42", lon: "-122.08" }], null, 2),
    errors: [{ status: 400, code: "geocode_error", meaning: "Missing env keys or upstream geocoder failure." }],
  },
  {
    id: "edge-assign-trip-driver",
    method: "EDGE",
    path: "<SUPABASE_URL>/functions/v1/assign-trip-drriver",
    title: "Assign Driver to Trip (Supabase Edge Function)",
    category: "Supabase Edge Functions",
    access: "Server Edge Function (the function name is spelled \"drriver\" in Supabase)",
    description: "Assigns a driver to a trip server-side. Portal clients should use POST /api/v1/trips/:id/assign instead.",
    headers: [{ name: "Authorization", required: true, valuePlaceholder: "Bearer <SUPABASE_ANON_KEY>", description: "Supabase project anon bearer header." }],
    bodyFields: [
      { name: "driverId", type: "number", required: true, description: "Positive driver id." },
      { name: "tripId", type: "number", required: true, description: "Positive trip id." },
    ],
    sampleRequestBody: JSON.stringify({ driverId: 19, tripId: 1042 }, null, 2),
    sampleResponseStatus: 200,
    sampleResponse: JSON.stringify({ message: "driver assigned successfully" }, null, 2),
    errors: [
      { status: 400, code: "invalid_request", meaning: "driverId or tripId is not a positive integer." },
      { status: 500, code: "assign_failed", meaning: "Could not assign driver to trip." },
    ],
  },
  {
    id: "passenger-me-get",
    method: "GET",
    path: "/api/v1/passenger/me",
    title: "Passenger Profile",
    category: "Passenger App",
    access: "Passenger (own account only)",
    description:
      "The signed-in passenger's profile: contact details, address, saved places (home, drop-off), client code, county and organization. Admin-only notes are never returned.",
    headers: DUAL_MOBILE_HEADERS,
    sampleResponseStatus: 200,
    sampleResponse: JSON.stringify(
      {
        ok: true,
        data: {
          user: { id: 88, name: "Alex Rivera", email: "alex@example.com", mobile: "+16145550133", address: { street: "1 Main St", city: "Columbus", state: "OH", zipcode: "43004" }, isActive: true },
          passenger: { id: 77, dob: "1951-04-02", clientCode: "C-1042", county: "Franklin", homeAddress: "1 Main St, Columbus OH", homeAddress2: null, dropOffAddress: "9 Care Way, Columbus OH", dropOffPhone: "6145550101", isActive: true },
          org: { id: 3, name: "ByPass", logo: null },
        },
      },
      null,
      2
    ),
    errors: [{ status: 403, code: "forbidden", meaning: "Not a passenger account, or no passenger profile is linked to it." }],
  },
  {
    id: "passenger-me-patch",
    method: "PATCH",
    path: "/api/v1/passenger/me",
    title: "Update Passenger Profile & Push Token",
    category: "Passenger App",
    access: "Passenger (own account only)",
    description:
      "Edits the passenger's name, address, saved places, drop-off phone and FCM push token. Date of birth, client code and county are managed by the office; mobile and email change through dispatch. Unknown fields are rejected.",
    headers: JSON_DUAL_MOBILE_HEADERS,
    bodyFields: [
      { name: "name", type: "string", description: "Display name, 1 to 120 characters." },
      { name: "address", type: "{ street, city, state, zipcode } | null", description: "Home address on the user record." },
      { name: "homeAddress", type: "string | null", description: "Saved home place." },
      { name: "homeAddress2", type: "string | null", description: "Second saved place." },
      { name: "dropOffAddress", type: "string | null", description: "Usual drop-off place." },
      { name: "dropOffPhone", type: "string | null", description: "Phone at the usual drop-off." },
      { name: "fcmToken", type: "string | null", description: "Firebase device token. Send on every app start and null on sign-out." },
    ],
    sampleRequestBody: JSON.stringify({ dropOffPhone: "6145550101", fcmToken: "fcm_device_token_here" }, null, 2),
    sampleResponseStatus: 200,
    sampleResponse: JSON.stringify({ ok: true, data: { user: { id: 88, name: "Alex Rivera" }, passenger: { id: 77, dropOffPhone: "6145550101" }, org: { id: 3 } } }, null, 2),
    errors: [
      { status: 400, code: "invalid_payload", meaning: "Unknown field or invalid value." },
      { status: 403, code: "forbidden", meaning: "Not a passenger account." },
    ],
  },
  {
    id: "passenger-trips-list",
    method: "GET",
    path: "/api/v1/passenger/trips",
    title: "List My Trips",
    category: "Passenger App",
    access: "Passenger (own trips only)",
    description:
      "The passenger's trips, each with a permissions block (what the app may offer: edit, cancel, verify location, rate) and the assigned driver's name, phone and vehicle. Charges, funding source, authorization and driver feedback are never returned.",
    headers: DUAL_MOBILE_HEADERS,
    queryParams: [
      { name: "scope", type: "\"today\" | \"upcoming\" | \"active\" | \"past\" | \"all\"", description: "Default upcoming. today is the org's local date; active is started to droppedOff; past is completed, cancelled or earlier dates." },
      { name: "from", type: "yyyy-mm-dd", description: "Earliest trip_date." },
      { name: "to", type: "yyyy-mm-dd", description: "Latest trip_date." },
      { name: "status", type: "string", description: "Comma-separated trip statuses." },
      { name: "limit", type: "number", description: "1 to 100, default 30." },
      { name: "offset", type: "number", description: "Paging offset." },
    ],
    sampleResponseStatus: 200,
    sampleResponse: JSON.stringify({ ok: true, data: { items: [PASSENGER_TRIP_SAMPLE], limit: 30, offset: 0, total: 1 } }, null, 2),
    errors: [{ status: 400, code: "invalid_request", meaning: "Unknown scope, status or malformed date." }],
  },
  {
    id: "passenger-trips-create",
    method: "POST",
    path: "/api/v1/passenger/trips",
    title: "Book a Trip",
    category: "Passenger App",
    access: "Passenger",
    description:
      "Requests a trip. It is created pending and unassigned: dispatch assigns the driver, funding source and charges, and desktop users are notified. The pickup must be at least PASSENGER_BOOKING_MIN_LEAD_MINUTES away (default 60, org time zone), the appointment cannot precede the pickup, and a round trip needs a return after the appointment. A second booking for the same pickup time is rejected, and PASSENGER_MAX_OPEN_TRIPS (default 20) caps unfinished trips.",
    headers: JSON_DUAL_MOBILE_HEADERS,
    bodyFields: [
      { name: "tripDate", type: "yyyy-mm-dd", required: true, description: "Pickup date." },
      { name: "tripTime", type: "HH:MM", required: true, description: "Requested pickup time (24 hour)." },
      { name: "appointmentDate", type: "yyyy-mm-dd", description: "Defaults to tripDate." },
      { name: "appointmentTime", type: "HH:MM", required: true, description: "Appointment time." },
      { name: "tripType", type: "\"one\" | \"round\"", description: "Default one." },
      { name: "returnTripDate", type: "yyyy-mm-dd", description: "Required for round trips." },
      { name: "returnTripTime", type: "HH:MM", description: "Required for round trips." },
      { name: "returnAppointmentDate", type: "yyyy-mm-dd", description: "Optional return appointment date." },
      { name: "returnAppointmentTime", type: "HH:MM", description: "Optional return appointment time." },
      { name: "spaceType", type: "\"amb\" | \"wch\" | \"str\" | \"brk\"", description: "Ambulatory, wheelchair, stretcher or bariatric. Default amb." },
      { name: "wheelChair", type: "boolean", description: "Defaults to true when spaceType is wch." },
      { name: "pickUpAddress", type: "{ street, city, state, zipcode }", required: true, description: "All four fields required; no other keys." },
      { name: "dropOffAddress", type: "{ street, city, state, zipcode }", required: true, description: "All four fields required; no other keys." },
      { name: "pickupLatlong", type: "{ lat, lon } | null", description: "Optional map pin. Confirm later with verify-location." },
      { name: "dropLatlong", type: "{ lat, lon } | null", description: "Optional map pin." },
      { name: "destinationName", type: "string | null", description: "Clinic or place name." },
      { name: "destinationPhone", type: "string | null", description: "Phone at the destination." },
      { name: "pickupComment", type: "string | null", description: "Notes for the driver, up to 500 characters." },
      { name: "dropoffComment", type: "string | null", description: "Drop-off notes." },
      { name: "extraPassengers", type: "{ number, spaceType }[]", description: "Escorts or attendants, up to 4." },
    ],
    sampleRequestBody: JSON.stringify(
      {
        tripDate: "2026-07-16",
        tripTime: "09:00",
        appointmentTime: "10:00",
        tripType: "one",
        spaceType: "amb",
        pickUpAddress: { street: "1 Main St", city: "Columbus", state: "OH", zipcode: "43004" },
        dropOffAddress: { street: "9 Care Way", city: "Columbus", state: "OH", zipcode: "43004" },
        destinationName: "Care Way Clinic",
        pickupComment: "Gate code 1234",
      },
      null,
      2
    ),
    sampleResponseStatus: 201,
    sampleResponse: JSON.stringify({ ok: true, data: PASSENGER_TRIP_SAMPLE }, null, 2),
    errors: [
      { status: 400, code: "invalid_payload", meaning: "Missing or unknown field, or a malformed date, time or address." },
      { status: 400, code: "invalid_schedule", meaning: "Appointment before pickup, or a return that is missing or too early." },
      { status: 400, code: "too_soon", meaning: "Pickup is closer than the booking lead time." },
      { status: 409, code: "duplicate_trip", meaning: "You already have a trip at that pickup time." },
      { status: 409, code: "too_many_open_trips", meaning: "Too many unfinished trips." },
    ],
  },
  {
    id: "passenger-trips-get",
    method: "GET",
    path: "/api/v1/passenger/trips/:id",
    title: "Get My Trip",
    category: "Passenger App",
    access: "Passenger (own trip only)",
    description:
      "One trip with permissions and the driver card. The pickup code (pick_up_otp) is included so the passenger can read it to the driver. Another passenger's trip returns 404.",
    headers: DUAL_MOBILE_HEADERS,
    pathParams: PASSENGER_TRIP_ID_PARAM,
    sampleResponseStatus: 200,
    sampleResponse: JSON.stringify({ ok: true, data: PASSENGER_TRIP_SAMPLE }, null, 2),
    errors: [{ status: 404, code: "not_found", meaning: "No such trip for this passenger." }],
  },
  {
    id: "passenger-trips-patch",
    method: "PATCH",
    path: "/api/v1/passenger/trips/:id",
    title: "Change My Trip (Schedule, Pickup/Drop-off, Notes)",
    category: "Passenger App",
    access: "Passenger (own trip only)",
    description:
      "Changes dates and times, pickup and drop-off addresses or pins, space type, escorts and notes. Schedule and address edits need status pending and are closed PASSENGER_CHANGE_CUTOFF_MINUTES (default 60) before the next pickup; notes stay editable until pickup. A moved address clears the old pins and the verified flag. Round trips: return fields only on a round trip, and only the return leg once the appointment leg is done. A schedule or address change notifies dispatch and the assigned driver, and is written to the trip history. Fields not listed (driver, status, charges, funding) are rejected.",
    headers: JSON_DUAL_MOBILE_HEADERS,
    pathParams: PASSENGER_TRIP_ID_PARAM,
    bodyFields: [
      { name: "tripDate / tripTime", type: "yyyy-mm-dd / HH:MM", description: "Pickup date and time." },
      { name: "appointmentDate / appointmentTime", type: "yyyy-mm-dd / HH:MM", description: "Appointment." },
      { name: "returnTripDate / returnTripTime", type: "yyyy-mm-dd / HH:MM", description: "Return pickup (round trips)." },
      { name: "returnAppointmentDate / returnAppointmentTime", type: "yyyy-mm-dd / HH:MM", description: "Return appointment." },
      { name: "pickUpAddress / dropOffAddress", type: "{ street, city, state, zipcode }", description: "New addresses." },
      { name: "pickupLatlong / dropLatlong", type: "{ lat, lon } | null", description: "New pins; resets the verified flag." },
      { name: "spaceType / wheelChair", type: "string / boolean", description: "Vehicle space needed." },
      { name: "pickupComment / dropoffComment / returnPickupComment / returnDropoffComment", type: "string | null", description: "Notes for the driver." },
      { name: "destinationName / destinationPhone", type: "string | null", description: "Destination details." },
      { name: "extraPassengers", type: "{ number, spaceType }[]", description: "Escorts, up to 4." },
    ],
    sampleRequestBody: JSON.stringify({ tripTime: "09:30", pickupComment: "Please call on arrival" }, null, 2),
    sampleResponseStatus: 200,
    sampleResponse: JSON.stringify({ ok: true, data: PASSENGER_TRIP_SAMPLE }, null, 2),
    errors: [
      { status: 400, code: "invalid_schedule", meaning: "The new schedule is out of order." },
      { status: 400, code: "too_soon", meaning: "The new pickup is closer than the booking lead time." },
      { status: 409, code: "change_closed", meaning: "Past the change cut-off, or the leg is already done. Call dispatch." },
      { status: 409, code: "invalid_state", meaning: "The passenger has been picked up or the trip is finished." },
      { status: 409, code: "conflict", meaning: "The trip changed while editing. Reload and retry." },
    ],
  },
  {
    id: "passenger-trips-cancel",
    method: "POST",
    path: "/api/v1/passenger/trips/:id/cancel",
    title: "Cancel My Trip",
    category: "Passenger App",
    access: "Passenger (own trip only)",
    description:
      "Cancels a pending or started trip with a reason. Sets cancelled_by_passenger and user_cancellation_reason, notifies the assigned driver and dispatch, and writes the trip history. A cancel inside the change cut-off still works and is flagged lateCancellation so the office can apply policy.",
    headers: JSON_DUAL_MOBILE_HEADERS,
    pathParams: PASSENGER_TRIP_ID_PARAM,
    bodyFields: [{ name: "reason", type: "string", required: true, description: "3 to 500 characters." }],
    sampleRequestBody: JSON.stringify({ reason: "Appointment was rescheduled" }, null, 2),
    sampleResponseStatus: 200,
    sampleResponse: JSON.stringify({ ok: true, data: { ...PASSENGER_TRIP_SAMPLE, trip_status: "cancelled", lateCancellation: false } }, null, 2),
    errors: [
      { status: 400, code: "invalid_payload", meaning: "A reason is required." },
      { status: 409, code: "invalid_state", meaning: "Already cancelled, picked up, or finished. Call dispatch." },
    ],
  },
  {
    id: "passenger-trips-verify-location",
    method: "POST",
    path: "/api/v1/passenger/trips/:id/verify-location",
    title: "Confirm Pickup & Drop-off Pins",
    category: "Passenger App",
    access: "Passenger (own trip only)",
    description:
      "The passenger confirms where they will be picked up and dropped off. Stores the pins, sets location_verified_by_user and notifies the driver. Distance is computed on the server from the route between the pins and saved as miles and customer_miles, keeping the driver's miles_covered; the client never sends miles. distanceMiles is null when the maps service is unavailable.",
    headers: JSON_DUAL_MOBILE_HEADERS,
    pathParams: PASSENGER_TRIP_ID_PARAM,
    bodyFields: [
      { name: "pickupLatlong", type: "{ lat, lon }", required: true, description: "Confirmed pickup pin." },
      { name: "dropLatlong", type: "{ lat, lon }", required: true, description: "Confirmed drop-off pin." },
    ],
    sampleRequestBody: JSON.stringify({ pickupLatlong: { lat: 39.9612, lon: -82.9988 }, dropLatlong: { lat: 39.9784, lon: -83.0012 } }, null, 2),
    sampleResponseStatus: 200,
    sampleResponse: JSON.stringify({ ok: true, data: { ...PASSENGER_TRIP_SAMPLE, location_verified_by_user: true, distanceMiles: 1.9 } }, null, 2),
    errors: [{ status: 409, code: "invalid_state", meaning: "The passenger has been picked up or the trip is finished." }],
  },
  {
    id: "passenger-trips-feedback",
    method: "POST",
    path: "/api/v1/passenger/trips/:id/feedback",
    title: "Rate My Trip",
    category: "Passenger App",
    access: "Passenger (own trip only)",
    description:
      "Rating from 0.5 to 5 in steps of 0.5 with optional text, after drop-off (droppedOff or completed). Sending again replaces the earlier rating. A rating of 2 or less notifies dispatch. Stored as { rating, feedback, created_at }.",
    headers: JSON_DUAL_MOBILE_HEADERS,
    pathParams: PASSENGER_TRIP_ID_PARAM,
    bodyFields: [
      { name: "rating", type: "number", required: true, description: "0.5 to 5, steps of 0.5." },
      { name: "feedback", type: "string", description: "Up to 1000 characters." },
    ],
    sampleRequestBody: JSON.stringify({ rating: 4.5, feedback: "Driver was very helpful" }, null, 2),
    sampleResponseStatus: 200,
    sampleResponse: JSON.stringify({ ok: true, data: { ...PASSENGER_TRIP_SAMPLE, trip_status: "completed", passenger_feedback: { rating: 4.5, feedback: "Driver was very helpful", created_at: "2026-07-16T15:04:05.000Z" } } }, null, 2),
    errors: [
      { status: 400, code: "invalid_payload", meaning: "Rating out of range or not a half step." },
      { status: 409, code: "invalid_state", meaning: "The trip has not reached drop-off yet." },
    ],
  },
  {
    id: "passenger-trips-track",
    method: "GET",
    path: "/api/v1/passenger/trips/:id/track",
    title: "Live Driver Tracking",
    category: "Passenger App",
    access: "Passenger (own trip only)",
    description:
      "Status for the where-is-my-driver screen: pins, driver card, pickup code and the driver's position. The position is returned only while the trip is started, pickedUp or dropping, never before or after. Poll every 10 to 15 seconds.",
    headers: DUAL_MOBILE_HEADERS,
    pathParams: PASSENGER_TRIP_ID_PARAM,
    sampleResponseStatus: 200,
    sampleResponse: JSON.stringify(
      {
        ok: true,
        data: {
          tripId: 1042,
          status: "started",
          active: true,
          appointmentCompleted: false,
          pickup: { lat: 39.9612, lon: -82.9988 },
          dropOff: { lat: 39.9784, lon: -83.0012 },
          driver: { id: 19, name: "Sam Patel", mobile: "+16145550177", vehicle: { name: "Van 4", make: "Ford", model: "Transit", color: "White", licensePlate: "ABC1234" } },
          driverLocation: { lat: 39.955, lon: -82.99, speed: 22 },
          pickUpOtp: "4812",
          returnPickUpOtp: null,
          updatedAt: "2026-07-16T13:02:11.000Z",
        },
      },
      null,
      2
    ),
    errors: [{ status: 404, code: "not_found", meaning: "No such trip for this passenger." }],
  },
  {
    id: "passenger-notifications-list",
    method: "GET",
    path: "/api/v1/passenger/notifications",
    title: "Notification Inbox",
    category: "Passenger App",
    access: "Passenger (own notifications only)",
    description:
      "The passenger's in-app inbox, newest first, with the unread count for the badge. Every push is also saved here, so a missed push or a phone without a push token is still readable. Returns 501 inbox_not_enabled until the notifications migration is applied.",
    headers: DUAL_MOBILE_HEADERS,
    queryParams: [
      { name: "unread", type: "1 | true", description: "Only unread notifications." },
      { name: "limit", type: "number", description: "1 to 100, default 30." },
      { name: "offset", type: "number", description: "Paging offset." },
    ],
    sampleResponseStatus: 200,
    sampleResponse: JSON.stringify(
      {
        ok: true,
        data: {
          items: [
            { id: 31, createdAt: "2026-07-16T13:01:00.000Z", tripId: 1042, title: "Driver En Route", message: "Your driver is on the way to pick you up.", read: false, readAt: null },
          ],
          unreadCount: 1,
          limit: 30,
          offset: 0,
          total: 1,
        },
      },
      null,
      2
    ),
    errors: [{ status: 501, code: "inbox_not_enabled", meaning: "The notifications table is not created yet." }],
  },
  {
    id: "passenger-notifications-read",
    method: "POST",
    path: "/api/v1/passenger/notifications/read",
    title: "Mark Notifications Read",
    category: "Passenger App",
    access: "Passenger (own notifications only)",
    description: "Marks the given notifications read, or all unread ones. Only the passenger's own rows can change, and only read_at.",
    headers: JSON_DUAL_MOBILE_HEADERS,
    bodyFields: [
      { name: "ids", type: "number[]", description: "1 to 200 notification ids. Send this or all, not both." },
      { name: "all", type: "true", description: "Mark every unread notification read." },
    ],
    sampleRequestBody: JSON.stringify({ ids: [31, 32] }, null, 2),
    sampleResponseStatus: 200,
    sampleResponse: JSON.stringify({ ok: true, data: { updated: 2 } }, null, 2),
    errors: [
      { status: 400, code: "invalid_payload", meaning: "Send either ids or all: true." },
      { status: 501, code: "inbox_not_enabled", meaning: "The notifications table is not created yet." },
    ],
  },
]
