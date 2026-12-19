// End-to-end tests of the mobility API (/api/v1/mobility and /api/v1/platform/mobility) against the LOCAL
// e2e stack: who may call what, one user reaching another's data, and a full quick ride with payment and refund.
//
//   E2E_PORTAL_URL=http://127.0.0.1:3100 E2E_SUPABASE_URL=http://127.0.0.1:55321 \
//   E2E_SUPABASE_ANON_KEY=... E2E_SUPABASE_SERVICE_ROLE_KEY=... E2E_PORTAL_API_KEY=e2e-local-portal-key \
//   node --test tests/e2e/api/
//
// The portal must run with MOBILITY_LOCAL_ROUTES=straight-line (no maps calls). The service-role key is the
// local stack's and is only used to set up fixtures (a city with fares, a platform admin). The suite refuses
// any host but localhost. Never point it at production.
import { test, before } from "node:test"
import assert from "node:assert/strict"
import { enrollTotp } from "./mfa.mjs"

const PORTAL = process.env.E2E_PORTAL_URL ?? "http://127.0.0.1:3100"
const SUPABASE = process.env.E2E_SUPABASE_URL ?? "http://127.0.0.1:55321"
const ANON = process.env.E2E_SUPABASE_ANON_KEY
const SERVICE = process.env.E2E_SUPABASE_SERVICE_ROLE_KEY
const API_KEY = process.env.E2E_PORTAL_API_KEY ?? "e2e-local-portal-key"
const PASSWORD = "E2e-Local-Only-1"

for (const url of [PORTAL, SUPABASE]) {
  if (!["127.0.0.1", "localhost"].includes(new URL(url).hostname)) {
    throw new Error(`Refusing to run mobility write tests against ${url}: local e2e stack only.`)
  }
}
if (!ANON || !SERVICE) throw new Error("E2E_SUPABASE_ANON_KEY and E2E_SUPABASE_SERVICE_ROLE_KEY are required (supabase status -o env --workdir tests/e2e)")

const TAG = Date.now().toString(36)
const PICKUP = { lat: 23.03, lng: 72.56, name: "Law Garden" }
const DROP = { lat: 23.0063, lng: 72.6012, name: "Kankaria Lake" }

async function rest(method, path, body, { token = SERVICE, profile = "mobility" } = {}) {
  const res = await fetch(`${SUPABASE}/rest/v1/${path}`, {
    method,
    headers: {
      apikey: token === SERVICE ? SERVICE : ANON,
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
      "content-profile": profile,
      "accept-profile": profile,
      prefer: "return=representation",
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  const json = await res.json().catch(() => null)
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${JSON.stringify(json)}`)
  return json
}

async function signUp(email) {
  const res = await fetch(`${SUPABASE}/auth/v1/signup`, {
    method: "POST",
    headers: { apikey: ANON, "content-type": "application/json" },
    body: JSON.stringify({ email, password: PASSWORD }),
  })
  const body = await res.json()
  assert.ok(res.ok && body.access_token, `sign-up ${email}: ${res.status} ${JSON.stringify(body)}`)
  return { token: body.access_token, id: body.user.id }
}

function client(token) {
  return async (method, path, body, headers = {}) => {
    const res = await fetch(`${PORTAL}/api/v1${path}`, {
      method,
      headers: {
        "x-api-key": API_KEY,
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(body ? { "content-type": "application/json" } : {}),
        ...headers,
      },
      body: body ? JSON.stringify(body) : undefined,
    })
    const json = await res.json().catch(() => null)
    return { status: res.status, ok: res.status >= 200 && res.status < 300, json, data: json?.data, code: json?.error?.code }
  }
}
const show = (r) => `${r.status} ${JSON.stringify(r.json)}`

// Every mobility route with a placeholder id: none may answer without a signed-in caller.
const MOBILITY_ROUTES = [
  ["GET", "/mobility/me"], ["POST", "/mobility/onboarding"], ["PATCH", "/mobility/profile"], ["POST", "/mobility/roles"],
  ["GET", "/mobility/cities"], ["POST", "/mobility/estimate"], ["GET", "/mobility/places/search?q=law"],
  ["GET", "/mobility/places/reverse?lat=23&lng=72"], ["POST", "/mobility/push-token"], ["DELETE", "/mobility/push-token"],
  ["GET", "/mobility/pilot"], ["POST", "/mobility/pilot/onboarding"], ["POST", "/mobility/pilot/documents"],
  ["POST", "/mobility/pilot/documents/upload"], ["POST", "/mobility/pilot/submit"], ["GET", "/mobility/pilot/availability"],
  ["PATCH", "/mobility/pilot/availability"], ["GET", "/mobility/pilot/offers"], ["GET", "/mobility/pilot/earnings"],
  ["POST", "/mobility/requests"], ["GET", "/mobility/requests/active"], ["GET", "/mobility/requests/1"],
  ["POST", "/mobility/requests/1/accept"], ["POST", "/mobility/requests/1/reject"], ["POST", "/mobility/requests/1/arrived"],
  ["POST", "/mobility/requests/1/start"], ["POST", "/mobility/requests/1/arrived-drop"], ["POST", "/mobility/requests/1/complete"],
  ["POST", "/mobility/requests/1/cancel"], ["POST", "/mobility/requests/1/otp"], ["GET", "/mobility/requests/1/media?kind=pickup_photo"],
  ["POST", "/mobility/requests/1/media"], ["GET", "/mobility/requests/1/chat"], ["POST", "/mobility/requests/1/chat"],
  ["POST", "/mobility/rides/quote"], ["POST", "/mobility/rides"], ["GET", "/mobility/rides/mine"], ["GET", "/mobility/rides/search"],
  ["GET", "/mobility/rides/1"], ["POST", "/mobility/rides/1/book"], ["POST", "/mobility/rides/1/start"],
  ["POST", "/mobility/rides/1/cancel"], ["GET", "/mobility/rides/1/chat"], ["POST", "/mobility/rides/1/chat"],
  ["GET", "/mobility/bookings/mine"], ["POST", "/mobility/bookings/1/cancel"], ["POST", "/mobility/bookings/1/pickup"],
  ["POST", "/mobility/bookings/1/drop"], ["POST", "/mobility/bookings/1/no-show"], ["POST", "/mobility/bookings/1/otp"],
  ["GET", "/mobility/payments"], ["GET", "/mobility/payments/1"], ["GET", "/mobility/payments/1/qr"],
  ["POST", "/mobility/payments/1/collect"],
]
const PLATFORM_ROUTES = [
  ["GET", "/platform/mobility/pilots"], ["GET", "/platform/mobility/pilots/00000000-0000-4000-9000-000000000001"],
  ["POST", "/platform/mobility/pilots/00000000-0000-4000-9000-000000000001/approve"],
  ["POST", "/platform/mobility/pilots/00000000-0000-4000-9000-000000000001/reject"],
  ["POST", "/platform/mobility/documents/1/review"], ["GET", "/platform/mobility/accounts"],
  ["GET", "/platform/mobility/accounts/00000000-0000-4000-9000-000000000001"],
  ["POST", "/platform/mobility/accounts/00000000-0000-4000-9000-000000000001/suspend"],
  ["POST", "/platform/mobility/accounts/00000000-0000-4000-9000-000000000001/restore"],
  ["GET", "/platform/mobility/fare-rules"], ["POST", "/platform/mobility/fare-rules"],
  ["GET", "/platform/mobility/payments"], ["POST", "/platform/mobility/payments/1"],
]

let passenger, pilot, rival, outsider, admin, adminAal1, anon, ids
before(async () => {
  // Fixtures (local stack, service role): a city with fares and dispatch settings, a platform admin.
  let [city] = await rest("GET", "cities?name=eq.E2E%20Ahmedabad&select=id")
  if (!city) {
    ;[city] = await rest("POST", "cities", { name: "E2E Ahmedabad", state: "Gujarat", center: "SRID=4326;POINT(72.5714 23.0225)", active: true })
    await rest("POST", "fare_rules", ["ride", "parcel", "shared"].map((service) => ({
      city_id: city.id, vehicle_type: "auto", service, base_paise: 3000, per_km_paise: 1200, per_min_paise: 150, minimum_paise: 4000,
      free_wait_min: 3, wait_per_min_paise: 150, parcel_medium_paise: 2000, parcel_large_paise: 4000, parcel_max_kg: 20,
      shared_max_per_km_paise: 300, commission_pct: 10, active: true,
    })))
    await rest("POST", "dispatch_settings", { city_id: city.id, offer_seconds: 60 })
  }

  const users = {}
  for (const name of ["passenger", "pilot", "rival", "outsider", "platform"]) users[name] = await signUp(`m-${name}-${TAG}@example.test`)
  await rest("POST", "platform_admins", { user_id: users.platform.id, note: "e2e" }, { profile: "public" })
  ids = Object.fromEntries(Object.entries(users).map(([k, v]) => [k, v.id]))
  ids.city = city.id

  passenger = client(users.passenger.token)
  pilot = client(users.pilot.token)
  rival = client(users.rival.token)
  outsider = client(users.outsider.token)
  adminAal1 = client(users.platform.token)
  anon = client(null)
  admin = client((await enrollTotp(SUPABASE, ANON, users.platform.token)).token)
  users.pilot.rpc = (fn, args) => rest("POST", `rpc/${fn}`, args, { token: users.pilot.token })
  users.rival.rpc = (fn, args) => rest("POST", `rpc/${fn}`, args, { token: users.rival.token })
  ids.ping = { pilot: users.pilot.rpc, rival: users.rival.rpc }
})

// ── Who may call what ────────────────────────────────────────────────────────────────────────────
test("auth: every mobility route refuses a missing API key, a missing token and a forged token", async () => {
  for (const [method, path] of MOBILITY_ROUTES) {
    const noKey = await fetch(`${PORTAL}/api/v1${path}`, { method })
    assert.equal(noKey.status, 401, `${method} ${path} without API key: ${noKey.status}`)
    const noToken = await anon(method, path, method === "GET" || method === "DELETE" ? undefined : {})
    assert.equal(noToken.status, 401, `${method} ${path} without token: ${show(noToken)}`)
    const forged = await client("not.a.jwt")(method, path, method === "GET" || method === "DELETE" ? undefined : {})
    assert.equal(forged.status, 401, `${method} ${path} with a forged token: ${show(forged)}`)
  }
})

test("auth: platform routes need a platform admin with two-step sign-in", async () => {
  for (const [method, path] of PLATFORM_ROUTES) {
    const body = method === "POST" ? {} : undefined
    const none = await anon(method, path, body)
    assert.equal(none.status, 401, `${method} ${path} signed out: ${show(none)}`)
    const user = await passenger(method, path, body)
    assert.equal(user.status, 403, `${method} ${path} as a passenger: ${show(user)}`)
    const aal1 = await adminAal1(method, path, body)
    assert.equal(aal1.status, 401, `${method} ${path} as admin without the code: ${show(aal1)}`)
    assert.equal(aal1.code, "mfa_required")
  }
  for (const path of ["/platform/mobility/pilots", "/platform/mobility/accounts", "/platform/mobility/fare-rules", "/platform/mobility/payments"]) {
    const ok = await admin("GET", path)
    assert.equal(ok.status, 200, `GET ${path} as admin with the code: ${show(ok)}`)
  }
})

test("onboarding: input is checked and an account is made once", async () => {
  const bad = await passenger("POST", "/mobility/onboarding", { name: "Asha", mobile: "12345", roles: ["passenger"] })
  assert.equal(bad.status, 422, show(bad))
  for (const [who, name, mobile, roles] of [
    [passenger, "Asha Mehta", "98110 00001", ["passenger"]],
    [outsider, "Otto Outsider", "98110 00002", ["passenger"]],
    [pilot, "Vikram Joshi", "98110 00003", ["pilot"]],
    [rival, "Ravi Rival", "98110 00004", ["pilot"]],
  ]) {
    const res = await who("POST", "/mobility/onboarding", { name, mobile: mobile.replace("00", String(TAG.length).padStart(2, "0")), cityId: ids.city, roles })
    assert.equal(res.status, 201, `${name}: ${show(res)}`)
  }
  const again = await passenger("POST", "/mobility/onboarding", { name: "Asha", mobile: "98110 09999", roles: ["passenger"] })
  assert.ok(again.status === 409, `second onboarding: ${show(again)}`)
})

test("roles: a passenger cannot use pilot routes; an unapproved pilot cannot go online", async () => {
  // The offers list is filtered to the caller in the database, so a passenger just gets none.
  const offers = await passenger("GET", "/mobility/pilot/offers")
  assert.ok([403, 404].includes(offers.status) || (offers.status === 200 && offers.data.offers.length === 0), show(offers))
  for (const [method, path, body] of [["PATCH", "/mobility/pilot/availability", { online: true }], ["GET", "/mobility/pilot/earnings"]]) {
    const res = await passenger(method, path, body)
    assert.ok([403, 404].includes(res.status), `${method} ${path} as passenger: ${show(res)}`)
  }
  const early = await pilot("PATCH", "/mobility/pilot/availability", { online: true, quickRide: true })
  assert.ok(early.status >= 400 && early.status < 500, `unapproved pilot online: ${show(early)}`)
})

async function becomePilot(who, id, registration) {
  const setup = await who("POST", "/mobility/pilot/onboarding", {
    licenceNumber: `GJ01 2019 ${registration.slice(-7)}`,
    licenceExpiry: "2030-01-01",
    vehicle: { type: "auto", make: "Bajaj", model: "RE", colour: "Green", registration, seats: 3, parcelCapable: true },
  })
  assert.ok(setup.ok, `pilot setup: ${show(setup)}`)
  for (const kind of ["driving_licence", "photo", "vehicle_rc", "insurance"]) {
    const slot = await who("POST", "/mobility/pilot/documents/upload", { kind, contentType: "image/png" })
    assert.ok(slot.ok, `${kind} upload slot: ${show(slot)}`)
    assert.ok(slot.data.path.startsWith(`${id}/`), "uploads go to the pilot's own folder")
    const put = await fetch(slot.data.uploadUrl, { method: "PUT", headers: { "content-type": "image/png" }, body: Buffer.from(PNG, "base64") })
    assert.ok(put.ok, `${kind} upload: ${put.status}`)
    const doc = await who("POST", "/mobility/pilot/documents", { kind, path: slot.data.path, expiresOn: "2030-01-01" })
    assert.ok(doc.ok, `${kind} record: ${show(doc)}`)
  }
  const submit = await who("POST", "/mobility/pilot/submit")
  assert.ok(submit.ok, `submit: ${show(submit)}`)
}
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII="

test("pilots: documents go to their own folder; someone else's path is refused; admin approves", async () => {
  await becomePilot(pilot, ids.pilot, `GJ01E${TAG.slice(-5).toUpperCase()}`)
  await becomePilot(rival, ids.rival, `GJ01R${TAG.slice(-5).toUpperCase()}`)
  const theft = await outsider("POST", "/mobility/pilot/documents", { kind: "photo", path: `${ids.pilot}/photo-x.png` })
  assert.ok(theft.status >= 400 && theft.status < 500, `another user's path: ${show(theft)}`)
  for (const id of [ids.pilot, ids.rival]) {
    const view = await admin("GET", `/platform/mobility/pilots/${id}`)
    assert.equal(view.status, 200, show(view))
    const ok = await admin("POST", `/platform/mobility/pilots/${id}/approve`, {})
    assert.ok(ok.ok, `approve: ${show(ok)}`)
  }
})

let request, pickupOtp, payment
test("quick ride: estimate, request, dispatch, first accept wins", async () => {
  for (const [who, rpc, at] of [[pilot, ids.ping.pilot, PICKUP], [rival, ids.ping.rival, { lat: 23.039, lng: 72.56 }]]) {
    const on = await who("PATCH", "/mobility/pilot/availability", { online: true, quickRide: true })
    assert.ok(on.ok, `online: ${show(on)}`)
    await rpc("ping", { p_lat: at.lat, p_lng: at.lng })
  }
  const tooClose = await passenger("POST", "/mobility/estimate", { pickup: PICKUP, drop: { ...PICKUP, name: "Next door" } })
  assert.equal(tooClose.status, 422, show(tooClose))
  const est = await passenger("POST", "/mobility/estimate", { pickup: PICKUP, drop: DROP })
  assert.ok(est.ok, show(est))
  const auto = est.data.options.find((o) => o.vehicleType === "auto")
  assert.equal(auto.pilotsNearby, 2, "both pilots counted nearby")

  const stolen = await outsider("POST", "/mobility/requests", { quoteId: est.data.quoteId, vehicleType: "auto" })
  assert.ok(stolen.status >= 400 && stolen.status < 500 && stolen.status !== 401, `someone else's quote: ${show(stolen)}`)
  const req = await passenger("POST", "/mobility/requests", { quoteId: est.data.quoteId, vehicleType: "auto", paymentMethod: "upi_qr" })
  assert.equal(req.status, 201, show(req))
  request = req.data.request
  pickupOtp = req.data.pickupOtp
  assert.match(pickupOtp, /^\d{4}$/)

  const est2 = await passenger("POST", "/mobility/estimate", { pickup: PICKUP, drop: DROP })
  const second = await passenger("POST", "/mobility/requests", { quoteId: est2.data.quoteId, vehicleType: "auto" })
  assert.equal(second.status, 409, `a second open trip: ${show(second)}`)
  assert.equal(second.code, "request_open")

  const offers = await pilot("GET", "/mobility/pilot/offers")
  assert.equal(offers.data.offers.length, 1, show(offers))
  assert.equal(offers.data.offers[0].requestId, request.id)
  assert.ok(!JSON.stringify(offers.json).includes("Asha"), "an offer does not name the passenger")
  const accept = await pilot("POST", `/mobility/requests/${request.id}/accept`)
  assert.ok(accept.ok, show(accept))
  const late = await rival("POST", `/mobility/requests/${request.id}/accept`)
  assert.ok(late.status === 409 || late.status === 410, `second accept: ${show(late)}`)
})

test("quick ride: other people can't read or act on the trip", async () => {
  for (const [who, label] of [[outsider, "outsider"], [rival, "losing pilot"]]) {
    for (const [method, path, body] of [
      ["GET", `/mobility/requests/${request.id}`], ["GET", `/mobility/requests/${request.id}/chat`],
      ["POST", `/mobility/requests/${request.id}/chat`, { kind: "text", body: "hi" }],
      ["POST", `/mobility/requests/${request.id}/cancel`, { reason: "not mine" }],
      ["POST", `/mobility/requests/${request.id}/arrived`], ["POST", `/mobility/requests/${request.id}/otp`],
      ["GET", `/mobility/requests/${request.id}/media?kind=pickup_photo`],
    ]) {
      const res = await who(method, path, body)
      assert.ok([403, 404, 409].includes(res.status), `${label} ${method} ${path}: ${show(res)}`)
    }
  }
  const mine = await passenger("GET", `/mobility/requests/${request.id}`)
  assert.equal(mine.status, 200, show(mine))
  assert.ok(!JSON.stringify(mine.json).includes("+91"), "the passenger never gets the pilot's phone number")
})

test("quick ride: wrong codes are counted and locked; the new code starts the trip", async () => {
  const arrived = await pilot("POST", `/mobility/requests/${request.id}/arrived`)
  assert.ok(arrived.ok, show(arrived))
  const wrong = pickupOtp === "0000" ? "1111" : "0000"
  const bad = await pilot("POST", `/mobility/requests/${request.id}/start`, { otp: "12a4" })
  assert.equal(bad.status, 422, `malformed code: ${show(bad)}`)
  for (let i = 0; i < 4; i++) {
    const res = await pilot("POST", `/mobility/requests/${request.id}/start`, { otp: wrong })
    assert.equal(res.status, 422, show(res))
  }
  const fifth = await pilot("POST", `/mobility/requests/${request.id}/start`, { otp: wrong })
  assert.equal(fifth.status, 423, `fifth wrong code locks: ${show(fifth)}`)
  const right = await pilot("POST", `/mobility/requests/${request.id}/start`, { otp: pickupOtp })
  assert.equal(right.status, 423, `the old right code is locked too: ${show(right)}`)
  const fresh = await passenger("POST", `/mobility/requests/${request.id}/otp`)
  assert.ok(fresh.ok, show(fresh))
  const start = await pilot("POST", `/mobility/requests/${request.id}/start`, { otp: fresh.data.otp })
  assert.ok(start.ok, show(start))
  const done = await pilot("POST", `/mobility/requests/${request.id}/complete`, {})
  assert.ok(done.ok, show(done))
})

test("payments: only the pilot collects; others can't see the receipt; admin refunds with a reason", async () => {
  const list = await passenger("GET", "/mobility/payments?as=payer")
  assert.equal(list.status, 200, show(list))
  payment = list.data.payments.find((p) => p.requestId === request.id)
  assert.ok(payment && payment.status === "due", `due payment: ${show(list)}`)
  assert.equal(payment.commissionPaise, null, "the payer doesn't see the commission")

  for (const [who, label] of [[outsider, "outsider"], [rival, "other pilot"]]) {
    const read = await who("GET", `/mobility/payments/${payment.id}`)
    assert.equal(read.status, 404, `${label} reads the receipt: ${show(read)}`)
    const collect = await who("POST", `/mobility/payments/${payment.id}/collect`, { method: "cash" })
    assert.ok(collect.status >= 400 && collect.status < 500, `${label} collects: ${show(collect)}`)
  }
  const selfPay = await passenger("POST", `/mobility/payments/${payment.id}/collect`, { method: "cash" })
  assert.ok(selfPay.status >= 400 && selfPay.status < 500, `payer marks own fare paid: ${show(selfPay)}`)
  const qrPassenger = await passenger("GET", `/mobility/payments/${payment.id}/qr`)
  assert.ok(qrPassenger.status >= 400 && qrPassenger.status < 500, `payer asks for the pilot's QR: ${show(qrPassenger)}`)

  const qr = await pilot("GET", `/mobility/payments/${payment.id}/qr`)
  assert.equal(qr.status, 200, show(qr))
  assert.equal(qr.data.sample, true, "the QR is labelled as a sample")
  assert.match(qr.data.uri, /^upi:\/\/pay\?/)
  assert.ok(qr.data.uri.includes(`am=${(payment.amountPaise / 100).toFixed(2)}`), qr.data.uri)

  const collected = await pilot("POST", `/mobility/payments/${payment.id}/collect`, { method: "upi_qr" })
  assert.ok(collected.ok, show(collected))
  const twice = await pilot("POST", `/mobility/payments/${payment.id}/collect`, { method: "cash" })
  assert.ok(twice.status === 409 || twice.status === 422, `collect twice: ${show(twice)}`)
  const seen = await passenger("GET", `/mobility/payments/${payment.id}`)
  assert.equal(seen.data.status, "collected")

  const earnings = await pilot("GET", "/mobility/pilot/earnings?period=today")
  assert.equal(earnings.status, 200, show(earnings))
  assert.equal(earnings.data.today.grossPaise, payment.amountPaise)
  assert.equal(earnings.data.today.netPaise, payment.amountPaise - Math.round(payment.amountPaise / 10))

  const noReason = await admin("POST", `/platform/mobility/payments/${payment.id}`, { status: "refunded", note: " " })
  assert.ok(noReason.status === 422, `refund without a reason: ${show(noReason)}`)
  const search = await admin("GET", `/platform/mobility/payments?q=${encodeURIComponent(payment.receiptNo)}`)
  assert.equal(search.data.payments.length, 1, show(search))
  const refund = await admin("POST", `/platform/mobility/payments/${payment.id}`, { status: "refunded", note: "Longer route than quoted" })
  assert.ok(refund.ok, show(refund))
  const final = await admin("POST", `/platform/mobility/payments/${payment.id}`, { status: "collected", note: "undo" })
  assert.ok(final.status === 409 || final.status === 422, `a refund is final: ${show(final)}`)
  const receipt = await passenger("GET", `/mobility/payments/${payment.id}`)
  assert.equal(receipt.data.status, "refunded")
  assert.equal(receipt.data.note, "Longer route than quoted")
})

test("tracking links: malformed and unknown tokens show nothing", async () => {
  for (const token of ["abc", "0".repeat(48), "../../etc/passwd"]) {
    const res = await anon("GET", `/mobility/track/${encodeURIComponent(token)}`)
    assert.equal(res.status, 404, `${token}: ${show(res)}`)
  }
})

test("rate limits: price checks are capped per account (each one is a paid maps call)", async () => {
  let refused = null
  for (let i = 0; i < 21 && !refused; i++) {
    const res = await outsider("POST", "/mobility/estimate", { pickup: PICKUP, drop: DROP })
    if (res.status === 429) refused = { i, res }
    else assert.equal(res.status, 200, `price check ${i + 1}: ${show(res)}`)
  }
  assert.ok(refused, "the 21st price check in a minute is refused")
  assert.equal(refused.i, 20, `refused at call ${refused.i + 1}`)
  assert.equal(refused.res.code, "rate_limited")
  const other = await passenger("POST", "/mobility/estimate", { pickup: PICKUP, drop: DROP })
  assert.equal(other.status, 200, `another account is not affected: ${show(other)}`)
})
