import assert from "node:assert/strict"
import { test } from "node:test"

import { FORM_POLICIES, decideSubmission, isTooFast, rememberSentMs } from "./form-policy.ts"
import { MemoryRateLimiter } from "./rate-limit.ts"

test("one demo request and one job application per email", () => {
  assert.deepEqual(decideSubmission("demo_request", { sameEmail: 0, ipLastHour: 0, ipLastDay: 0 }), { ok: true })
  const dup = decideSubmission("demo_request", { sameEmail: 1, ipLastHour: 0, ipLastDay: 0 })
  assert.equal(dup.ok, false)
  assert.equal(!dup.ok && dup.reason, "duplicate")
  const job = decideSubmission("career_application", { sameEmail: 1, ipLastHour: 0, ipLastDay: 0 })
  assert.equal(!job.ok && job.reason, "duplicate")
})

test("per-IP limits apply across forms", () => {
  const hour = FORM_POLICIES.demo_request.perIpPerHour
  const day = FORM_POLICIES.demo_request.perIpPerDay
  assert.equal(decideSubmission("demo_request", { sameEmail: 0, ipLastHour: hour - 1, ipLastDay: 0 }).ok, true)
  const r1 = decideSubmission("demo_request", { sameEmail: 0, ipLastHour: hour, ipLastDay: 0 })
  assert.equal(!r1.ok && r1.reason, "rate_limited")
  assert.equal(decideSubmission("demo_request", { sameEmail: 0, ipLastHour: 0, ipLastDay: day }).ok, false)
})

test("password reset can repeat, up to the hourly cap", () => {
  const cap = FORM_POLICIES.password_reset.perEmailPerHour
  assert.equal(decideSubmission("password_reset", { sameEmail: cap - 1, ipLastHour: 0, ipLastDay: 0 }).ok, true)
  const r = decideSubmission("password_reset", { sameEmail: cap, ipLastHour: 0, ipLastDay: 0 })
  assert.equal(!r.ok && r.reason, "rate_limited")
  assert.equal(rememberSentMs("password_reset"), 0)
})

test("time trap flags instant, missing and forged timestamps", () => {
  const now = 1_800_000_000_000
  assert.equal(isTooFast("demo_request", String(now - 10_000), now), false)
  assert.equal(isTooFast("demo_request", String(now - 500), now), true)
  assert.equal(isTooFast("demo_request", null, now), true)
  assert.equal(isTooFast("demo_request", "abc", now), true)
  assert.equal(isTooFast("demo_request", String(now + 60_000), now), true)
  assert.equal(isTooFast("demo_request", String(now - 30 * 86_400_000), now), true)
  assert.equal(isTooFast("password_reset", null, now), false)
})

test("memory limiter blocks bursts and resets after the window", () => {
  let now = 0
  const limiter = new MemoryRateLimiter(() => now)
  const rules = [{ limit: 2, windowMs: 60_000 }]
  assert.equal(limiter.hit("a", rules).ok, true)
  assert.equal(limiter.hit("a", rules).ok, true)
  const blocked = limiter.hit("a", rules)
  assert.equal(blocked.ok, false)
  assert.ok(!blocked.ok && blocked.retryAfterMs > 0)
  assert.equal(limiter.hit("b", rules).ok, true, "keys are independent")
  now += 60_001
  assert.equal(limiter.hit("a", rules).ok, true)
})

test("memory limiter stays bounded under a flood of keys", () => {
  const limiter = new MemoryRateLimiter(() => 0, 100)
  for (let i = 0; i < 1000; i++) limiter.hit(`ip-${i}`, [{ limit: 1, windowMs: 60_000 }])
  // Internal map size isn't exposed; the newest key must still be tracked.
  assert.equal(limiter.hit("ip-999", [{ limit: 1, windowMs: 60_000 }]).ok, false)
})
