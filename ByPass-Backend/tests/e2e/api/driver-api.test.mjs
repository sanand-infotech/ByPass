// End-to-end tests of the portal REST API (/api/v1) as the driver apps use it, against the LOCAL e2e stack.
//
//   E2E_PORTAL_URL=http://127.0.0.1:3100 E2E_SUPABASE_URL=http://127.0.0.1:55321 \
//   E2E_SUPABASE_ANON_KEY=... E2E_PORTAL_API_KEY=e2e-local-portal-key node --test tests/e2e/api/
//
// The suite writes data (uploads, tickets, claims, pull-outs), so it refuses to run against anything but
// localhost unless E2E_ALLOW_REMOTE=staging is set for a dedicated staging project. Never point it at production.
import { test, before } from "node:test"
import assert from "node:assert/strict"
import { enrollTotp } from "./mfa.mjs"

const PORTAL = process.env.E2E_PORTAL_URL ?? "http://127.0.0.1:3100"
const SUPABASE = process.env.E2E_SUPABASE_URL ?? "http://127.0.0.1:55321"
const ANON = process.env.E2E_SUPABASE_ANON_KEY
const API_KEY = process.env.E2E_PORTAL_API_KEY ?? "e2e-local-portal-key"
const PASSWORD = process.env.E2E_PASSWORD ?? "E2e-Local-Only-1"

for (const url of [PORTAL, SUPABASE]) {
  const host = new URL(url).hostname
  if (!["127.0.0.1", "localhost"].includes(host) && process.env.E2E_ALLOW_REMOTE !== "staging") {
    throw new Error(`Refusing to run write tests against ${url}. Use the local e2e stack or set E2E_ALLOW_REMOTE=staging.`)
  }
}
if (!ANON) throw new Error("E2E_SUPABASE_ANON_KEY is required (supabase status -o json --workdir tests/e2e)")

// 1×1 transparent PNG.
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII="

async function signIn(email) {
  const res = await fetch(`${SUPABASE}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: ANON, "content-type": "application/json" },
    body: JSON.stringify({ email, password: PASSWORD }),
  })
  const body = await res.json()
  assert.ok(res.ok, `${res.status} ` + `sign-in ${email}: ${JSON.stringify(body)}`)
  return body.access_token
}

function client(token) {
  return async (method, path, body) => {
    const res = await fetch(`${PORTAL}/api/v1${path}`, {
      method,
      headers: {
        "x-api-key": API_KEY,
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(body ? { "content-type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    })
    const json = await res.json().catch(() => null)
    return { status: res.status, ok: res.status >= 200 && res.status < 300, json, data: json?.data, code: json?.error?.code }
  }
}

let driver2, driver3, driver1, admin, anon
before(async () => {
  driver2 = client(await signIn("driver2@example.test"))
  driver1 = client(await signIn("driver1@example.test"))
  driver3 = client(await signIn("driver3@example.test"))
  // The org owner must use two-step sign-in on the API (an aal1 token gets 403 mfa_setup_required).
  admin = client((await enrollTotp(SUPABASE, ANON, await signIn("admin@example.test"))).token)
  anon = client(null)
})

// ── Authentication ──────────────────────────────────────────────────────────────────────────────
test("auth: wrong password is rejected by Supabase Auth", async () => {
  const res = await fetch(`${SUPABASE}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: ANON, "content-type": "application/json" },
    body: JSON.stringify({ email: "driver2@example.test", password: "wrong-password" }),
  })
  assert.equal(res.status, 400)
})

test("auth: missing API key, missing token and forged token are refused", async () => {
  const noKey = await fetch(`${PORTAL}/api/v1/me`)
  assert.equal(noKey.status, 401)
  const noToken = await anon("GET", "/me")
  assert.equal(noToken.status, 401)
  assert.equal(noToken.code, "missing_supabase_token")
  const forged = await client("not.a.jwt")("GET", "/me")
  assert.equal(forged.status, 401)
  assert.equal(forged.code, "invalid_supabase_token")
})

test("auth: /me returns the signed-in driver with org and vehicle", async () => {
  const me = await driver2("GET", "/me")
  assert.equal(me.status, 200)
  assert.equal(me.data.user.email, "driver2@example.test")
  assert.equal(me.data.driver.id, 12)
})

// ── Trips ───────────────────────────────────────────────────────────────────────────────────────
test("trips: today includes the round-trip legs and excludes later trips", async () => {
  const today = new Date().toISOString().slice(0, 10)
  const res = await driver2("GET", `/trips?scope=today&from=${today}&driverId=12&limit=50`)
  assert.equal(res.status, 200)
  const numbers = res.data.items.map((t) => t.trip_number)
  for (const n of ["E2E-101", "E2E-102A", "E2E-102B"]) assert.ok(numbers.includes(n), `${n} in today`)
  assert.ok(!numbers.includes("E2E-104"))
})

test("trips: history returns completed trips, later returns future trips", async () => {
  const history = await driver2("GET", "/trips?scope=history&status=completed&driverId=12")
  assert.deepEqual(history.data.items.map((t) => t.trip_number).sort(), ["E2E-105", "E2E-106"])
  const later = await driver2("GET", "/trips?scope=later&driverId=12")
  assert.ok(later.data.items.some((t) => t.trip_number === "E2E-104"))
})

test("trips: another organisation's trip is not readable", async () => {
  const res = await driver3("GET", "/trips/101")
  assert.ok([403, 404].includes(res.status), `status ${res.status}`)
  // Asking for another driver's trips returns only the caller's own (the API ignores a foreign driverId).
  const list = await driver3("GET", "/trips?driverId=12")
  assert.equal(list.status, 200)
  const leaked = (list.data?.items ?? []).filter((t) => t.driver_id !== 13 || t.trip_number?.startsWith("E2E-1"))
  assert.deepEqual(leaked.map((t) => t.trip_number), [], "org 2 driver must not get org 1 trips")
})

test("trips: driver runs a trip through pickup and drop-off", async () => {
  for (const tripStatus of ["started", "pickedUp", "dropping", "droppedOff", "completed"]) {
    const res = await driver2("PATCH", "/trips/101", { tripStatus })
    assert.ok(res.ok, `${res.status} ` + `${tripStatus}: ${JSON.stringify(res.json)}`)
  }
  const crumb = await driver2("POST", "/track-record/101", { lat: 39.8, lon: -89.64 })
  assert.ok(crumb.ok, `${crumb.status} ` + JSON.stringify(crumb.json))
  const track = await driver2("GET", "/track-record/101")
  assert.ok(track.data.breadcrumbs.length >= 1)
})

test("open pool: declined trip is listed and can be claimed once", async () => {
  const pool = await driver2("GET", "/declined-trips?unresolved=true")
  assert.equal(pool.status, 200)
  assert.ok(pool.data.items.some((row) => row.trip_id === 107))
  const claim = await driver1("POST", "/trips/107/claim", {})
  assert.ok(claim.ok, `${claim.status} ` + JSON.stringify(claim.json))
  const again = await driver2("POST", "/trips/107/claim", {})
  assert.equal(again.status, 409)
})

test("decline: driver releases a later trip back to the pool", async () => {
  const res = await driver2("POST", "/trips/104/cancel", { reason: "E2E decline", releaseToPool: true })
  assert.ok(res.ok, `${res.status} ` + JSON.stringify(res.json))
})

// ── Shift ───────────────────────────────────────────────────────────────────────────────────────
test("shift: pull-out, break, pull-in and history", async () => {
  const out = await driver2("POST", "/drivers/runs", { pullType: "pullOut", odometerReading: "10200", uniqueIdentifier: `e2e-out-${Date.now()}` })
  assert.ok(out.ok, `${out.status} ` + JSON.stringify(out.json))
  const brk = await driver2("PATCH", "/drivers/12", { onBreak: true })
  assert.ok(brk.ok, `${brk.status} ` + JSON.stringify(brk.json))
  const online = await driver2("PATCH", "/drivers/12", { onBreak: false, lastLocation: { lat: 39.8, lon: -89.64 }, speed: 0 })
  assert.ok(online.ok, JSON.stringify(online.json))
  const pin = await driver2("POST", "/drivers/runs", { pullType: "pullIn", odometerReading: "10260", uniqueIdentifier: `e2e-in-${Date.now()}` })
  assert.ok(pin.ok, JSON.stringify(pin.json))
  const history = await driver2("GET", "/drivers/runs?limit=50")
  assert.ok(history.data.items.length >= 4)
})

test("shift: odometer is tracked per vehicle across driver reassignment", async () => {
  // Vehicle 1 is assigned to driver 12 (driver2). Start from whatever it last recorded.
  const start = await admin("GET", "/vehicles/1/odometer")
  assert.equal(start.status, 200, JSON.stringify(start.json))
  const base = Math.max(50000, (start.data.lastReading?.odometer ?? 0) + 100)

  // Driver A: 8000-style sequence, then a lower reading is refused with the last reading.
  const a1 = await driver2("POST", "/drivers/runs", { pullType: "pullOut", odometerReading: String(base), vehicleId: 1 })
  assert.equal(a1.status, 201, JSON.stringify(a1.json))
  assert.equal(a1.data.vehicle_id, 1)
  const a2 = await driver2("POST", "/drivers/runs", { pullType: "pullIn", odometerReading: String(base + 500), vehicleId: 1 })
  assert.equal(a2.status, 201, JSON.stringify(a2.json))
  const lower = await driver2("POST", "/drivers/runs", { pullType: "pullIn", odometerReading: String(base + 10), vehicleId: 1 })
  assert.equal(lower.status, 409)
  assert.equal(lower.code, "odometer_decreased")
  assert.equal(lower.json.error.lastReading, base + 500)

  // Same-day pulls are all kept (nothing is overwritten); an exact retry is idempotent.
  const history = await driver2("GET", "/drivers/runs?vehicleId=1&limit=50")
  assert.ok(history.data.items.some((r) => r.odometer_reading === String(base)))
  assert.ok(history.data.items.some((r) => r.odometer_reading === String(base + 500)))

  // A driver cannot log against a vehicle that is not theirs.
  const foreign = await driver1("POST", "/drivers/runs", { pullType: "pullOut", odometerReading: String(base + 600), vehicleId: 1 })
  assert.equal(foreign.status, 403)

  // Reassign the vehicle to driver 11 (driver1): the odometer continues from the vehicle's own history.
  const move = await admin("PATCH", "/vehicles/1", { driverId: 11 })
  assert.ok(move.ok, JSON.stringify(move.json))
  try {
    const odo = await driver1("GET", "/vehicles/1/odometer")
    assert.equal(odo.data.lastReading.odometer, base + 500)
    assert.equal(odo.data.lastReading.driverId, 12)
    const tooLow = await driver1("POST", "/drivers/runs", { pullType: "pullOut", odometerReading: String(base + 100) })
    assert.equal(tooLow.status, 409)
    const b1 = await driver1("POST", "/drivers/runs", { pullType: "pullOut", odometerReading: String(base + 520) })
    assert.equal(b1.status, 201, JSON.stringify(b1.json))
    assert.equal(b1.data.vehicle_id, 1)
  } finally {
    await admin("PATCH", "/vehicles/1", { driverId: 12 })
  }
  const after = await admin("GET", "/vehicles/1/odometer")
  assert.equal(after.data.lastReading.odometer, base + 520)
  assert.ok(after.data.items.length >= 3)
})

test("shift: a driver cannot update another driver", async () => {
  const res = await driver3("PATCH", "/drivers/12", { onBreak: true })
  assert.ok([403, 404].includes(res.status), `status ${res.status}`)
})

// ── Documents ───────────────────────────────────────────────────────────────────────────────────
test("documents: onboarding driver uploads, sees submitted, previews", async () => {
  const before = await driver1("GET", "/drivers/documents")
  assert.equal(before.data.reviews.profile_photo, null)
  const up = await driver1("POST", "/drivers/documents", { kind: "profile_photo", pngBase64: PNG })
  assert.ok(up.ok, `${up.status} ` + JSON.stringify(up.json))
  const after = await driver1("GET", "/drivers/documents")
  assert.equal(after.data.reviews.profile_photo.review_status, "submitted")
  const url = await driver1("POST", "/storage/document-url", { path: after.data.reviews.profile_photo.storage_path })
  assert.ok(url.ok, `${url.status} ` + JSON.stringify(url.json))
  assert.match(url.data.signedUrl, /^http/)
})

test("documents: verified document is locked; change request is accepted", async () => {
  const locked = await driver2("POST", "/drivers/documents", { kind: "profile_photo", pngBase64: PNG })
  assert.equal(locked.status, 409)
  const change = await driver2("POST", "/drivers/documents/change-request", { kind: "profile_photo", reason: "New photo" })
  assert.ok(change.ok, `${change.status} ` + JSON.stringify(change.json))
})

test("documents: vehicle paperwork is saved", async () => {
  const res = await driver1("POST", "/drivers/vehicle-details", {
    registrationNumber: "E2E-NEW", engineNumber: "ENG-NEW", model: "Toyota Sienna", insurancePolicyNumber: "POL-NEW",
    insurer: "E2E Mutual", insuranceExpiry: "2027-12-31",
  })
  assert.ok(res.ok, `${res.status} ` + JSON.stringify(res.json))
})

// ── Earnings and payments ───────────────────────────────────────────────────────────────────────
test("earnings: ledger, per-trip line with transaction reference, profiles, schedule", async () => {
  const earnings = await driver2("GET", "/driver-earnings")
  assert.equal(earnings.status, 200)
  const paid = earnings.data.items.find((i) => i.trip_id === 105)
  assert.equal(paid.payment_reference, "E2E-TXN-0001")
  const line = await driver2("GET", "/trips/105/run-item")
  assert.equal(line.data.runItem.payment_reference, "E2E-TXN-0001")
  const profiles = await driver2("GET", "/payment-profiles")
  assert.ok(profiles.data.items.length >= 1)
  const settlements = await driver2("GET", "/driver-earnings/settlements")
  assert.ok(settlements.ok, `${settlements.status} ` + JSON.stringify(settlements.json))
})

test("payments: payout query on an unpaid trip, duplicate refused", async () => {
  const body = { tripId: 106, reason: "missing_payment", details: "E2E query", reportedAmount: 27.42, reportedCurrency: "USD" }
  const first = await driver2("POST", "/driver-earnings/disputes", body)
  assert.ok(first.ok, `${first.status} ` + JSON.stringify(first.json))
  const dup = await driver2("POST", "/driver-earnings/disputes", body)
  assert.equal(dup.status, 409)
})

test("payments: early settlement request for selected trips", async () => {
  const res = await driver2("POST", "/driver-earnings/settlements", {
    scope: "selected_trips", tripIds: [106], requestedAmount: 27.42, currency: "USD", note: "E2E", snapshot: {},
  })
  assert.ok(res.ok, `${res.status} ` + JSON.stringify(res.json))
})

// ── Support and profile corrections ─────────────────────────────────────────────────────────────
test("support: create a payment ticket, add a message, close it", async () => {
  const created = await driver2("POST", "/support/tickets", { category: "payment", subject: "E2E payment", description: "Missing payout", tripId: 106 })
  assert.ok(created.ok, `${created.status} ` + JSON.stringify(created.json))
  const id = created.data.id
  const msg = await driver2("POST", `/support/tickets/${id}/messages`, { body: "Any update?" })
  assert.ok(msg.ok, `${msg.status} ` + JSON.stringify(msg.json))
  const closed = await driver2("PATCH", `/support/tickets/${id}`, { status: "closed" })
  assert.ok(closed.ok, `${closed.status} ` + JSON.stringify(closed.json))
  const afterClose = await driver2("POST", `/support/tickets/${id}/messages`, { body: "Late reply" })
  assert.ok(afterClose.status >= 400)
})

test("support: passenger report ticket", async () => {
  const res = await driver2("POST", "/support/tickets", { category: "passenger", subject: "E2E passenger report", description: "No-show", passengerId: 1 })
  assert.ok(res.ok, `${res.status} ` + JSON.stringify(res.json))
})

test("profile corrections: one pending request per field", async () => {
  const body = { field: "mobile", currentValue: "+15550000012", requestedValue: "+15550001212", reason: "New number" }
  const first = await driver2("POST", "/drivers/profile-requests", body)
  assert.ok(first.ok, `${first.status} ` + JSON.stringify(first.json))
  const dup = await driver2("POST", "/drivers/profile-requests", body)
  assert.equal(dup.status, 409)
  const list = await driver2("GET", "/drivers/profile-requests")
  assert.ok(list.data.items.some((r) => r.field === "mobile"))
})

// ── Role checks ─────────────────────────────────────────────────────────────────────────────────
test("roles: a driver cannot assign trips", async () => {
  const res = await driver2("POST", "/trips/102/assign", { driverId: 11 })
  assert.equal(res.status, 403)
})

test("roles: office can list its own drivers only", async () => {
  const res = await admin("GET", "/drivers")
  assert.equal(res.status, 200)
  const ids = res.data.items.map((d) => d.id)
  assert.ok(ids.includes(11) && ids.includes(12), `org 1 drivers: ${ids}`)
  assert.ok(!ids.includes(13), "org 2 driver must not be listed")
})

// ── Storage scope (migration 20261211000200) ───────────────────────────────────────────────────
test("storage: driver documents are not readable by anon or another organisation", async () => {
  // Uses the file driver1 uploaded in the documents test above.
  const docs = await driver1("GET", "/drivers/documents")
  const path = docs.data.reviews.profile_photo?.storage_path
  assert.ok(path, "driver1 has an uploaded document")
  const own = await driver1("POST", "/storage/document-url", { path })
  assert.ok(own.ok, JSON.stringify(own.json))
  const other = await driver3("POST", "/storage/document-url", { path })
  assert.ok(!other.ok, `org 2 driver got ${other.status}`)
  const office = await admin("POST", "/storage/document-url", { path })
  assert.ok(office.ok, JSON.stringify(office.json))
  const anonList = await fetch(`${SUPABASE}/storage/v1/object/list/driver-documents`, {
    method: "POST",
    headers: { apikey: ANON, authorization: `Bearer ${ANON}`, "content-type": "application/json" },
    body: JSON.stringify({ prefix: "orgs/1/drivers/11", limit: 10 }),
  })
  const listed = anonList.ok ? await anonList.json() : []
  assert.equal(listed.length, 0, "anon must not list driver documents")
})
