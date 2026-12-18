# Edge Functions

The six functions below are tracked for deployment (not yet deployed to the ByPass project) and live
under `supabase/functions/`. Shared code lives in `_shared/`; each function has its own entrypoint,
handler, and service where appropriate. `get_location_from_address` is a legacy local alias for
geocoding, not a deployed function, and the deploy-all script skips it.

All functions use the shared CORS helper where applicable. The production function inventory and
local configuration were verified during backend recovery. The unified deployment workflow deploys
the tracked production functions, but refuses to proceed until migration history is reconciled.

## Inventory

| Function | Deployed | Responsibility | Runtime secrets |
|---|---:|---|---|
| `assign-trip-drriver` | yes | Assigns a trip to a driver | `SB_URL`, `SB_SERVICE_ROLE_KEY` |
| `create_login_entry` | yes | Inserts a login-history entry | `SB_URL`, `SB_SERVICE_ROLE_KEY` |
| `create_user` | yes | Creates an Auth user and corresponding role-specific database rows | `SB_URL`, `SB_SERVICE_ROLE_KEY` |
| `send_sms` | yes | Sends an SMS through Twilio | `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILLIO_SID`, `TWILLIO_PHONE` |
| `super-responder` | yes | Geocodes an address using the configured geocoding provider | `GEOCODE_API_KEY`, `GEOCODE_API_ENDPOINT` |
| `trips_notifications` | yes | Sends FCM notifications to one user or a user group | `FCM_SERVICE_ACCOUNT_JSON_BASE64`; `SB_URL` and `SB_SERVICE_ROLE_KEY` optional (falls back to the built-in `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`) |
| `get_location_from_address` | no | Legacy geocoding alias; excluded from production deploys | `GEOCODE_API_KEY`, `GEOCODE_API_ENDPOINT` |

Supabase injects `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`, but the recovered functions use the
custom `SB_URL` and `SB_SERVICE_ROLE_KEY` names. Preserve those runtime secret names until the
functions and their callers are deliberately migrated together.

## Request bodies

```jsonc
// create_user
{
  "userData": {
    "user_type": "driver|passenger|desktop",
    "email": "...",
    "mobile": "...",
    "org_id": 1
  },
  "driversTable": {},
  "passengersTable": {},
  "desktopTable": {}
}

// create_login_entry
{ "userId": 1, "orgId": 1, "latLon": "lat,lon" }

// trips_notifications
{ "userId": 0, "userType": "driver", "orgId": 1, "title": "...", "message": "...", "tripId": 123 }

// send_sms
{ "phone": "+1..." }

// assign-trip-drriver
// See supabase/functions/assign-trip-drriver/handler.ts for the validated request contract.

// geocoding functions
{ "address": "..." }
```

## Dependencies

- `npm:@supabase/supabase-js@2`: database-backed functions.
- `npm:google-auth-library@9`: FCM authentication in `trips_notifications`.
- `https://deno.land/x/twilio@0.1.1`: `send_sms`.
- Shared CORS and geocoding helpers: `supabase/functions/_shared/`.

## Firebase credential handling

`trips_notifications` parses `FCM_SERVICE_ACCOUNT_JSON_BASE64` from its runtime environment; no
service-account file is bundled with the function. CI reads the GitHub secret `FCM_SERVICE_ACCOUNT_JSON`,
encodes it in a temporary mode-600 file, stores it as the Supabase runtime secret, and removes the
temporary file. The raw credential must never be committed.

For local development, set `FCM_SERVICE_ACCOUNT_JSON_BASE64` in the ignored
`supabase/functions/.env` file using a test Firebase service-account JSON encoded as base64.

## Configuration and authorization

`supabase/config.jsonc` holds the verified `verify_jwt` settings for deployed functions. The local
legacy geocoding alias is not part of the production function inventory. `verify_jwt` only enforces
that a caller has a valid JWT; it does not provide application-level authorization.

Several recovered endpoints use the service-role key and do not implement caller-level authorization.
Treat this as a security finding: restrict access through a reviewed change before expanding usage.
See [00-audit-report.md](00-audit-report.md) for the findings and evidence.

## Adding a function

1. Add `supabase/functions/<name>/index.ts`; keep request handling and business logic in separate
   modules when the endpoint has non-trivial behavior.
2. Add its `verify_jwt` setting to `supabase/config.jsonc`.
3. Run `node scripts/sync-workflow-options.mjs` to update the per-function workflow dropdown.
4. Add focused tests and run the validation commands in [06-local-development.md](06-local-development.md).
5. Commit the function and configuration together. The unified production workflow discovers function
   entrypoints automatically; the per-function workflow dropdown must also be synchronized.
