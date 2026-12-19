import { test } from "node:test"
import assert from "node:assert/strict"

import { CALLER_LIMITS, checkCallerLimit } from "./limits.ts"
import { MemoryRateLimiter } from "../security/rate-limit.ts"

test("a caller is allowed up to the limit, then asked to wait", () => {
  const limiter = new MemoryRateLimiter(() => 0)
  for (let i = 0; i < CALLER_LIMITS.chat[0].limit; i++) {
    assert.equal(checkCallerLimit(limiter, "chat", "acct-1"), null, `message ${i + 1} is allowed`)
  }
  const wait = checkCallerLimit(limiter, "chat", "acct-1")
  assert.ok(wait !== null && wait >= 1, "the next message waits")
})

test("one caller's burst does not block another caller", () => {
  const limiter = new MemoryRateLimiter(() => 0)
  for (let i = 0; i < 100; i++) checkCallerLimit(limiter, "route", "acct-a")
  assert.equal(checkCallerLimit(limiter, "route", "acct-b"), null)
})

test("each bucket counts separately for the same caller", () => {
  const limiter = new MemoryRateLimiter(() => 0)
  for (let i = 0; i < 100; i++) checkCallerLimit(limiter, "route", "acct-c")
  assert.equal(checkCallerLimit(limiter, "places", "acct-c"), null)
})

test("the window resets after a minute", () => {
  let t = 0
  const limiter = new MemoryRateLimiter(() => t)
  for (let i = 0; i < CALLER_LIMITS.route[0].limit; i++) checkCallerLimit(limiter, "route", "acct-d")
  assert.notEqual(checkCallerLimit(limiter, "route", "acct-d"), null)
  t = 61_000
  assert.equal(checkCallerLimit(limiter, "route", "acct-d"), null)
})
