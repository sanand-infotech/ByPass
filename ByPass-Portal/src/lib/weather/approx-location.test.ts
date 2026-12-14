import { test } from "node:test"
import assert from "node:assert/strict"

import { approxLocationFromHeaders } from "./approx-location.ts"

const from = (h: Record<string, string>) => (name: string) => h[name] ?? null

test("reads and rounds Vercel geo headers", () => {
  const loc = approxLocationFromHeaders(
    from({
      "x-vercel-ip-latitude": "39.9612",
      "x-vercel-ip-longitude": "-82.9988",
      "x-vercel-ip-city": "Columbus",
      "x-vercel-ip-country-region": "OH",
      "x-vercel-ip-country": "US",
    })
  )
  assert.deepEqual(loc, { latitude: 40, longitude: -83, city: "Columbus", region: "OH", country: "US" })
})

test("decodes URL-encoded city names", () => {
  const loc = approxLocationFromHeaders(
    from({ "x-vercel-ip-latitude": "48.85", "x-vercel-ip-longitude": "2.35", "x-vercel-ip-city": "S%C3%A3o%20Paulo" })
  )
  assert.equal(loc?.city, "São Paulo")
  assert.equal(loc?.region, null)
})

test("no headers, bad numbers or 0,0 give null", () => {
  assert.equal(approxLocationFromHeaders(from({})), null)
  assert.equal(approxLocationFromHeaders(from({ "x-vercel-ip-latitude": "abc", "x-vercel-ip-longitude": "1" })), null)
  assert.equal(approxLocationFromHeaders(from({ "x-vercel-ip-latitude": "95", "x-vercel-ip-longitude": "1" })), null)
  assert.equal(approxLocationFromHeaders(from({ "x-vercel-ip-latitude": "0", "x-vercel-ip-longitude": "0" })), null)
})
