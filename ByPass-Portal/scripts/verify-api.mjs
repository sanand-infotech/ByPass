#!/usr/bin/env node
/**
 * Verifies that every /api/v1/* and /api/maps/* endpoint documented in
 * src/lib/api/docs-catalog.ts maps to a real route handler, has valid JSON
 * sample payloads, and (when a server is running) matches live HTTP responses.
 *
 * Usage:
 *   npm run verify:api
 *   TEST_API_EMAIL=... TEST_API_PASSWORD=... npm run verify:api
 *   TEST_SUPABASE_TOKEN=... BASE_URL=http://127.0.0.1:3000 npm run verify:api -- --live
 */

import fs from "node:fs"
import path from "node:path"
import vm from "node:vm"
import ts from "typescript"

const ROOT = process.cwd()
const REQUIRE_LIVE = process.argv.includes("--live")

function loadEnvLocal() {
  const envPath = path.join(ROOT, ".env.local")
  const env = {}
  if (!fs.existsSync(envPath)) return env
  for (const rawLine of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith("#")) continue
    const eqIdx = line.indexOf("=")
    if (eqIdx === -1) continue
    const key = line.slice(0, eqIdx).trim()
    let val = line.slice(eqIdx + 1).trim()
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1)
    }
    env[key] = val
  }
  return env
}

function loadDocsCatalog() {
  const filePath = path.join(ROOT, "src/lib/api/docs-catalog.ts")
  const source = fs.readFileSync(filePath, "utf8")
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  })
  const mod = { exports: {} }
  const wrapper = vm.runInThisContext(
    `(function(exports, module) {\n${transpiled.outputText}\n})`
  )
  wrapper(mod.exports, mod)
  return mod.exports.API_ENDPOINTS
}

function walkApiRoutes(dir, basePrefix = "") {
  const results = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      results.push(...walkApiRoutes(full, `${basePrefix}/${entry.name}`))
    } else if (entry.name === "route.ts") {
      results.push(`/api${basePrefix}`)
    }
  }
  return results
}

function normalizeRoutePattern(routePath) {
  return routePath
    .replace(/\[([^\]]+)\]/g, ":$1")
    .replace(/\/+/g, "/")
}

function checkStaticContracts(endpoints) {
  const errors = []
  const apiRoutesDir = path.join(ROOT, "src/app/api")
  const realRoutes = new Set(
    walkApiRoutes(apiRoutesDir).map(normalizeRoutePattern)
  )

  const documentedLocalPaths = new Set()

  for (const ep of endpoints) {
    if (ep.path.startsWith("/api/")) {
      const normalized = normalizeRoutePattern(ep.path)
      documentedLocalPaths.add(normalized)
      // Allow matching :id / :tripId regardless of param name by replacing :word with :*
      const wildcardMatch = [...realRoutes].some(
        (r) => r.replace(/:[^/]+/g, ":*") === normalized.replace(/:[^/]+/g, ":*")
      )
      if (!wildcardMatch) {
        errors.push(`[missing-route] ${ep.id}: no route.ts found for ${ep.path}`)
      }
    }

    if (ep.sampleRequestBody) {
      try {
        JSON.parse(ep.sampleRequestBody)
      } catch (err) {
        errors.push(`[bad-request-json] ${ep.id}: ${err.message}`)
      }
    }

    if (ep.sampleResponse && !ep.sampleResponse.startsWith("//")) {
      try {
        const parsed = JSON.parse(ep.sampleResponse)
        if (ep.path.startsWith("/api/v1/") && (parsed?.ok !== true || !("data" in parsed))) {
          errors.push(`[bad-envelope] ${ep.id}: /api/v1 sampleResponse must have { ok: true, data }`)
        }
      } catch (err) {
        errors.push(`[bad-response-json] ${ep.id}: ${err.message}`)
      }
    }
  }

  for (const realRoute of realRoutes) {
    if (!realRoute.startsWith("/api/v1/")) continue
    const covered = [...documentedLocalPaths].some(
      (d) => d.replace(/:[^/]+/g, ":*") === realRoute.replace(/:[^/]+/g, ":*")
    )
    if (!covered) {
      errors.push(`[undocumented-route] ${realRoute} has route.ts but is missing from docs-catalog.ts`)
    }
  }

  return errors
}

function topLevelKeysCompare(sampleStr, liveObj) {
  try {
    const sample = JSON.parse(sampleStr)
    const sData = sample?.data
    const lData = liveObj?.data
    if (
      !sData ||
      !lData ||
      typeof sData !== "object" ||
      typeof lData !== "object" ||
      Array.isArray(sData) ||
      Array.isArray(lData)
    ) {
      return null
    }
    const sKeys = Object.keys(sData)
    const lKeys = Object.keys(lData)
    return {
      missing: sKeys.filter((k) => !lKeys.includes(k)),
      extra: lKeys.filter((k) => !sKeys.includes(k)),
    }
  } catch {
    return null
  }
}

async function resolveBearerToken(env) {
  if (process.env.TEST_SUPABASE_TOKEN) return process.env.TEST_SUPABASE_TOKEN.trim()
  const email = process.env.TEST_API_EMAIL
  const password = process.env.TEST_API_PASSWORD
  const sbUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL
  const sbAnon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!email || !password || !sbUrl || !sbAnon) return null

  const res = await fetch(`${sbUrl}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: {
      apikey: sbAnon,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ email, password }),
  })
  if (!res.ok) {
    throw new Error(`Supabase sign-in failed with HTTP ${res.status}`)
  }
  const data = await res.json()
  return data.access_token || null
}

async function runLiveChecks(endpoints, env) {
  const baseUrl = (process.env.BASE_URL || "http://127.0.0.1:3000").replace(/\/$/, "")
  const rawKeys = process.env.PORTAL_REST_API_KEYS || env.PORTAL_REST_API_KEYS || ""
  const apiKey = rawKeys.split(",")[0]?.trim() || ""

  if (!apiKey) {
    return {
      skipped: true,
      reason: "PORTAL_REST_API_KEYS not configured in env/.env.local.",
      failures: [],
      passed: 0,
    }
  }

  let healthRes
  try {
    healthRes = await fetch(`${baseUrl}/api/v1/health`, {
      headers: { "x-api-key": apiKey },
    })
  } catch (err) {
    return {
      skipped: !REQUIRE_LIVE,
      reason: `Server not reachable at ${baseUrl} (${err.message}). Start Next.js to run live HTTP verification.`,
      failures: REQUIRE_LIVE ? [`Server unreachable at ${baseUrl}`] : [],
      passed: 0,
    }
  }

  const failures = []
  let passed = 0
  const byId = new Map(endpoints.map((e) => [e.id, e]))

  const healthJson = await healthRes.json().catch(() => null)
  if (healthRes.status !== 200 || healthJson?.ok !== true) {
    failures.push(`GET /api/v1/health returned HTTP ${healthRes.status}`)
  } else {
    const diff = topLevelKeysCompare(byId.get("v1-health")?.sampleResponse || "{}", healthJson)
    if (diff && (diff.missing.length || diff.extra.length)) {
      failures.push(`GET /api/v1/health key drift: ${JSON.stringify(diff)}`)
    } else {
      passed++
    }
  }

  const token = await resolveBearerToken(env)
  if (!token) {
    return {
      skipped: false,
      note: "Verified /api/v1/health live. Set TEST_API_EMAIL & TEST_API_PASSWORD (or TEST_SUPABASE_TOKEN) to also verify authenticated /api/v1/* GET endpoints.",
      failures,
      passed,
    }
  }

  const readChecks = [
    { id: "v1-me", path: "/api/v1/me" },
    { id: "v1-trips-list", path: "/api/v1/trips?limit=5" },
    { id: "v1-declined-list", path: "/api/v1/declined-trips?limit=5" },
    { id: "v1-drivers-list", path: "/api/v1/drivers" },
    { id: "v1-drivers-runs-list", path: "/api/v1/drivers/runs?limit=5" },
    { id: "v1-passengers-list", path: "/api/v1/passengers?limit=5" },
    { id: "v1-vehicles-list", path: "/api/v1/vehicles" },
    { id: "v1-funding-list", path: "/api/v1/funding-sources" },
    { id: "v1-driver-earnings", path: "/api/v1/driver-earnings" },
    { id: "v1-maps-geocode", path: "/api/v1/maps/geocode?address=Columbus+Ohio" },
    { id: "v1-maps-autocomplete", path: "/api/v1/maps/autocomplete?input=Columbus" },
  ]

  for (const check of readChecks) {
    const res = await fetch(`${baseUrl}${check.path}`, {
      headers: {
        "x-api-key": apiKey,
        Authorization: `Bearer ${token}`,
      },
    })
    const json = await res.json().catch(() => null)
    if (res.status !== 200 || json?.ok !== true) {
      failures.push(`${check.path} -> HTTP ${res.status} (${json?.error?.code ?? "unknown"})`)
      continue
    }
    const diff = topLevelKeysCompare(byId.get(check.id)?.sampleResponse || "{}", json)
    if (diff && (diff.missing.length || diff.extra.length)) {
      failures.push(`${check.path} data keys differ from docs: ${JSON.stringify(diff)}`)
    } else {
      passed++
    }
  }

  return { skipped: false, failures, passed }
}

async function main() {
  const env = loadEnvLocal()
  const endpoints = loadDocsCatalog()
  console.log(`Loaded ${endpoints.length} documented endpoints from docs-catalog.ts`)

  const staticErrors = checkStaticContracts(endpoints)
  if (staticErrors.length > 0) {
    console.error("\nStatic API contract failures:")
    for (const err of staticErrors) console.error("  -", err)
    process.exit(1)
  }
  console.log("Static route & JSON envelope checks passed.")

  const live = await runLiveChecks(endpoints, env)
  if (live.skipped) {
    console.log(`\nLive HTTP checks skipped: ${live.reason}`)
  } else {
    console.log(`\nLive HTTP checks passed: ${live.passed}`)
    if (live.note) console.log(`Note: ${live.note}`)
  }

  if (live.failures.length > 0) {
    console.error("\nLive API contract failures:")
    for (const f of live.failures) console.error("  -", f)
    process.exit(1)
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
