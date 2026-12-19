// Dispatch load test for quick rides, against the LOCAL e2e stack and a local portal.
// Many pilots online, many passengers asking at once, pilots racing to accept. Checks that no pilot ends up
// with two trips, no trip with two pilots, every request is answered without a server error, and reports
// how many were matched and how long each step took.
//
//   E2E_PORTAL_URL=http://127.0.0.1:3100 E2E_SUPABASE_URL=http://127.0.0.1:55321 E2E_SUPABASE_ANON_KEY=... \
//   E2E_SUPABASE_SERVICE_ROLE_KEY=... E2E_JWT_SECRET=... E2E_PORTAL_API_KEY=e2e-local-portal-key \
//   LOAD_PILOTS=30 LOAD_PASSENGERS=40 node tests/e2e/load/dispatch-load.mjs
//
// Users are created with the local Auth admin API and signed with the local stack's JWT secret, so the test
// isn't throttled by the sign-in rate limit. Local only: it refuses any other host.
// Timings from `next dev` are much slower than a production build; compare runs with each other, not with production.
import { createHmac } from "node:crypto"

const PORTAL = process.env.E2E_PORTAL_URL ?? "http://127.0.0.1:3100"
const SUPABASE = process.env.E2E_SUPABASE_URL ?? "http://127.0.0.1:55321"
const ANON = process.env.E2E_SUPABASE_ANON_KEY
const SERVICE = process.env.E2E_SUPABASE_SERVICE_ROLE_KEY
const SECRET = process.env.E2E_JWT_SECRET
const API_KEY = process.env.E2E_PORTAL_API_KEY ?? "e2e-local-portal-key"
const PILOTS = Number(process.env.LOAD_PILOTS ?? 30)
const PASSENGERS = Number(process.env.LOAD_PASSENGERS ?? 40)
// Every pilot accepts at once and each request is offered to a batch of pilots, so most accepts lose a race and
// that pilot waits for the next round. 8 rounds left 2-3 of 100 pilots unmatched on some runs; 20 gives room.
const ROUNDS = Number(process.env.LOAD_ROUNDS ?? 20)

for (const url of [PORTAL, SUPABASE]) {
  if (!["127.0.0.1", "localhost"].includes(new URL(url).hostname)) throw new Error(`Refusing to load-test ${url}: local only.`)
}
if (!ANON || !SERVICE || !SECRET) throw new Error("E2E_SUPABASE_ANON_KEY, E2E_SUPABASE_SERVICE_ROLE_KEY and E2E_JWT_SECRET are required")

const TAG = Date.now().toString(36).slice(-6)
const CENTER = { lat: 23.03, lng: 72.56 }
const timings = {}
const failures = []
let serverErrors = 0

function near(center, maxMeters) {
  const d = (Math.random() * maxMeters) / 111_000
  const a = Math.random() * Math.PI * 2
  return { lat: center.lat + d * Math.sin(a), lng: center.lng + (d * Math.cos(a)) / Math.cos((center.lat * Math.PI) / 180) }
}

function token(sub) {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url")
  const now = Math.floor(Date.now() / 1000)
  const head = b64({ alg: "HS256", typ: "JWT" })
  const body = b64({ sub, role: "authenticated", aud: "authenticated", aal: "aal1", iat: now, exp: now + 3600 })
  return `${head}.${body}.${createHmac("sha256", SECRET).update(`${head}.${body}`).digest("base64url")}`
}

async function rest(method, path, body, { auth = SERVICE, profile = "mobility" } = {}) {
  const res = await fetch(`${SUPABASE}/rest/v1/${path}`, {
    method,
    headers: {
      apikey: auth === SERVICE ? SERVICE : ANON, authorization: `Bearer ${auth}`, "content-type": "application/json",
      "content-profile": profile, "accept-profile": profile, prefer: "return=representation",
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  const json = await res.json().catch(() => null)
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${JSON.stringify(json)}`)
  return json
}

async function api(who, label, method, path, body) {
  const t0 = performance.now()
  const res = await fetch(`${PORTAL}/api/v1${path}`, {
    method,
    headers: { "x-api-key": API_KEY, authorization: `Bearer ${who.token}`, ...(body ? { "content-type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  const json = await res.json().catch(() => null)
  ;(timings[label] ??= []).push(performance.now() - t0)
  if (res.status >= 500) {
    serverErrors++
    failures.push(`${label}: ${res.status} ${JSON.stringify(json)}`)
  }
  return { status: res.status, ok: res.ok, data: json?.data, code: json?.error?.code }
}

async function pool(items, size, fn) {
  const out = []
  let i = 0
  await Promise.all(Array.from({ length: size }, async () => {
    while (i < items.length) {
      const n = i++
      out[n] = await fn(items[n], n)
    }
  }))
  return out
}

const pct = (xs, p) => {
  const s = [...xs].sort((a, b) => a - b)
  return s.length ? Math.round(s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]) : 0
}

async function main() {
  console.log(`Dispatch load test: ${PILOTS} pilots, ${PASSENGERS} passengers, up to ${ROUNDS} accept rounds (tag ${TAG})`)

  // City with fares; offers last 60 s so slow local rounds don't expire them.
  let [city] = await rest("GET", "cities?name=eq.E2E%20Ahmedabad&select=id")
  if (!city) {
    ;[city] = await rest("POST", "cities", { name: "E2E Ahmedabad", state: "Gujarat", center: "SRID=4326;POINT(72.5714 23.0225)", active: true })
    await rest("POST", "fare_rules", ["ride", "parcel", "shared"].map((service) => ({
      city_id: city.id, vehicle_type: "auto", service, base_paise: 3000, per_km_paise: 1200, per_min_paise: 150, minimum_paise: 4000,
      free_wait_min: 3, wait_per_min_paise: 150, parcel_medium_paise: 2000, parcel_large_paise: 4000, parcel_max_kg: 20,
      shared_max_per_km_paise: 300, commission_pct: 10, active: true,
    })))
  }
  await rest("POST", "dispatch_settings?on_conflict=city_id", { city_id: city.id, offer_seconds: 60 }, {}).catch(async () => {
    await rest("PATCH", `dispatch_settings?city_id=eq.${city.id}`, { offer_seconds: 60 })
  })

  // Users (Auth admin API), then mobility rows for them.
  const makeUser = async (kind, i) => {
    const res = await fetch(`${SUPABASE}/auth/v1/admin/users`, {
      method: "POST",
      headers: { apikey: SERVICE, authorization: `Bearer ${SERVICE}`, "content-type": "application/json" },
      body: JSON.stringify({ email: `load-${kind}-${TAG}-${i}@example.test`, password: "E2e-Local-Only-1", email_confirm: true }),
    })
    const u = await res.json()
    if (!res.ok) throw new Error(`create user: ${res.status} ${JSON.stringify(u)}`)
    return { id: u.id, token: token(u.id), i }
  }
  const pilots = await pool([...Array(PILOTS).keys()], 10, (i) => makeUser("pilot", i))
  const riders = await pool([...Array(PASSENGERS).keys()], 10, (i) => makeUser("rider", i))
  const mobile = (n) => `+919${String(Date.now() % 1_000_000).padStart(6, "0").slice(0, 4)}${String(n).padStart(5, "0")}`
  await rest("POST", "accounts", [...pilots, ...riders].map((u, n) => ({
    id: u.id, name: `Load ${n}`, email: `load-${TAG}-${n}@example.test`, mobile: mobile(n), city_id: city.id,
  })))
  await rest("POST", "account_roles", [
    ...pilots.map((u) => ({ account_id: u.id, role: "pilot", status: "active" })),
    ...riders.map((u) => ({ account_id: u.id, role: "passenger", status: "active" })),
  ])
  const vehicles = await rest("POST", "pilot_vehicles", pilots.map((u, n) => ({
    pilot_id: u.id, vehicle_type: "auto", make: "Bajaj", model: "RE", colour: "Green",
    registration: `GJ${TAG.slice(-4).toUpperCase()}${String(n).padStart(4, "0")}`.slice(0, 12), seats: 3, status: "approved",
  })))
  await rest("POST", "pilot_profiles", pilots.map((u, n) => ({
    account_id: u.id, verification: "approved", licence_number: `GJ01LOAD${TAG}${n}`.toUpperCase().slice(0, 20), city_id: city.id,
    active_vehicle_id: vehicles.find((v) => v.pilot_id === u.id).id,
  })))
  await rest("POST", "pilot_presence?on_conflict=account_id", pilots.map((u) => ({ account_id: u.id })), {}).catch(() => {})

  // Pilots online, scattered within 2.5 km of the centre.
  await pool(pilots, 10, async (p) => {
    const on = await api(p, "availability", "PATCH", "/mobility/pilot/availability", { online: true, quickRide: true })
    if (!on.ok) failures.push(`pilot ${p.i} online: ${on.status} ${on.code}`)
    const at = near(CENTER, 2500)
    await rest("POST", "rpc/ping", { p_lat: at.lat, p_lng: at.lng }, { auth: p.token })
  })

  // Every passenger asks at once.
  const t0 = performance.now()
  const requests = await Promise.all(riders.map(async (r) => {
    const pickup = { ...near(CENTER, 2000), name: "Pickup" }
    const drop = { ...near(pickup, 6000), name: "Drop" }
    if (Math.abs(drop.lat - pickup.lat) + Math.abs(drop.lng - pickup.lng) < 0.004) drop.lat += 0.02
    const est = await api(r, "estimate", "POST", "/mobility/estimate", { pickup, drop })
    if (!est.ok) return { rider: r, error: `estimate ${est.status} ${est.code}` }
    const req = await api(r, "request", "POST", "/mobility/requests", { quoteId: est.data.quoteId, vehicleType: "auto" })
    if (!req.ok) return { rider: r, error: `request ${req.status} ${req.code}` }
    return { rider: r, id: req.data.request.id }
  }))
  const asked = performance.now() - t0
  const created = requests.filter((r) => r.id)
  for (const r of requests.filter((r) => r.error)) failures.push(`passenger ${r.rider.i}: ${r.error}`)

  // Accept rounds: every free pilot looks at their offers and accepts the first; between rounds the server
  // re-dispatches what is still searching (what the cron job does every few seconds).
  const busy = new Set()
  let accepted = 0, lostRaces = 0
  for (let round = 1; round <= ROUNDS; round++) {
    const results = await Promise.all(pilots.filter((p) => !busy.has(p.id)).map(async (p) => {
      const offers = await api(p, "offers", "GET", "/mobility/pilot/offers")
      const offer = offers.data?.offers?.[0]
      if (!offer) return "none"
      const res = await api(p, "accept", "POST", `/mobility/requests/${offer.requestId}/accept`)
      if (res.ok) { busy.add(p.id); return "accepted" }
      return "lost"
    }))
    accepted += results.filter((x) => x === "accepted").length
    lostRaces += results.filter((x) => x === "lost").length
    const searching = await rest("GET", `ride_requests?select=id&status=eq.searching&id=in.(${created.map((r) => r.id).join(",") || 0})`)
    if (!searching.length || busy.size === pilots.length) break
    await rest("POST", "rpc/dispatch_tick", {})
    await new Promise((r) => setTimeout(r, 500))
  }

  // Invariants, read straight from the database.
  const rows = await rest("GET", `ride_requests?select=id,status,pilot_id&id=in.(${created.map((r) => r.id).join(",") || 0})`)
  // Our pilots may also have taken requests left searching by an earlier run, so check them across all trips.
  const pilotTrips = await rest("GET", `ride_requests?select=id,status,pilot_id&pilot_id=in.(${pilots.map((p) => p.id).join(",")})`)
  const byPilot = new Map()
  for (const r of pilotTrips.filter((r) => ["accepted", "arrived_pickup", "in_progress", "arrived_drop"].includes(r.status))) {
    byPilot.set(r.pilot_id, (byPilot.get(r.pilot_id) ?? 0) + 1)
  }
  const doubleBooked = [...byPilot.values()].filter((n) => n > 1).length
  const offers = await rest("GET", `request_offers?select=request_id,pilot_id,status&status=eq.accepted&request_id=in.(${created.map((r) => r.id).join(",") || 0})`)
  const acceptsPerRequest = new Map()
  for (const o of offers) acceptsPerRequest.set(o.request_id, (acceptsPerRequest.get(o.request_id) ?? 0) + 1)
  const doubleAccepted = [...acceptsPerRequest.values()].filter((n) => n > 1).length
  const mismatched = rows.filter((r) => r.pilot_id && offers.find((o) => o.request_id === r.id)?.pilot_id !== r.pilot_id).length
  const statuses = Object.fromEntries(Object.entries(rows.reduce((m, r) => ((m[r.status] = (m[r.status] ?? 0) + 1), m), {})))
  const matched = pilotTrips.length
  const earlier = pilotTrips.filter((t) => !created.some((r) => r.id === t.id)).length
  const expectMatched = Math.min(PILOTS, created.length + earlier)

  console.log(`\nRequests created: ${created.length}/${PASSENGERS} in ${Math.round(asked)} ms; statuses ${JSON.stringify(statuses)}`)
  console.log(`Matched: ${matched} (best possible ${expectMatched}${earlier ? `, ${earlier} left over from an earlier run` : ""}); accepts ${accepted}, lost races ${lostRaces}`)
  console.log(`Pilots with two open trips: ${doubleBooked}; requests with two accepted offers: ${doubleAccepted}; pilot/offer mismatches: ${mismatched}`)
  console.log(`Server errors (5xx): ${serverErrors}`)
  console.log("\nTimings (ms)   count    p50    p95    max")
  for (const [k, xs] of Object.entries(timings)) {
    console.log(`${k.padEnd(14)} ${String(xs.length).padStart(5)} ${String(pct(xs, 50)).padStart(6)} ${String(pct(xs, 95)).padStart(6)} ${String(Math.round(Math.max(...xs))).padStart(6)}`)
  }

  const problems = [...failures]
  if (doubleBooked) problems.push(`${doubleBooked} pilots have two open trips`)
  if (doubleAccepted) problems.push(`${doubleAccepted} requests have two accepted offers`)
  if (mismatched) problems.push(`${mismatched} requests whose pilot isn't the accepted offer`)
  if (created.length < PASSENGERS) problems.push(`${PASSENGERS - created.length} requests were not created`)
  if (matched < expectMatched) problems.push(`only ${matched} of ${expectMatched} possible matches`)
  if (problems.length) {
    console.log(`\nFAIL\n- ${problems.slice(0, 20).join("\n- ")}`)
    process.exit(1)
  }
  console.log("\nPASS")
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
