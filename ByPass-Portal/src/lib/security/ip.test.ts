import assert from "node:assert/strict"
import { test } from "node:test"

import { clientIpFrom, ipMatchesAny, parseIp, parseIpRule, parseIpRules, safeRedirectPath } from "./ip.ts"

test("parses IPv4 and IPv6, rejects junk", () => {
  assert.equal(parseIp("203.0.113.7")?.version, 4)
  assert.equal(parseIp("2001:db8::1")?.version, 6)
  assert.equal(parseIp("::1")?.version, 6)
  assert.equal(parseIp("[2001:db8::1]")?.version, 6)
  for (const bad of ["", "256.1.1.1", "1.2.3", "1.2.3.4.5", "abc", "2001:db8:::1", "1:2:3:4:5:6:7:8:9", "01.2.3.x"]) {
    assert.equal(parseIp(bad), null, bad)
  }
})

test("IPv4-mapped IPv6 is treated as IPv4", () => {
  const mapped = parseIp("::ffff:192.0.2.10")
  assert.deepEqual(mapped, parseIp("192.0.2.10"))
  assert.ok(ipMatchesAny("::ffff:192.0.2.10", parseIpRules("192.0.2.0/24")))
})

test("CIDR and exact matching", () => {
  const rules = parseIpRules("203.0.113.0/24, 198.51.100.7\n2001:db8:abcd::/48")
  assert.equal(rules.length, 3)
  assert.ok(ipMatchesAny("203.0.113.200", rules))
  assert.ok(!ipMatchesAny("203.0.114.1", rules))
  assert.ok(ipMatchesAny("198.51.100.7", rules))
  assert.ok(!ipMatchesAny("198.51.100.8", rules))
  assert.ok(ipMatchesAny("2001:db8:abcd:12::5", rules))
  assert.ok(!ipMatchesAny("2001:db8:abce::5", rules))
  assert.ok(ipMatchesAny("8.8.8.8", parseIpRules("0.0.0.0/0")))
  assert.ok(!ipMatchesAny(null, rules))
  assert.ok(!ipMatchesAny("not-an-ip", rules))
  assert.ok(!ipMatchesAny("203.0.113.1", []))
})

test("invalid rules are skipped", () => {
  assert.equal(parseIpRule("10.0.0.0/33"), null)
  assert.equal(parseIpRule("10.0.0.0/8/1"), null)
  assert.equal(parseIpRule("2001:db8::/129"), null)
  assert.equal(parseIpRules("bogus, 10.0.0.1, , 10.0.0.0/abc").length, 1)
  assert.deepEqual(parseIpRules(undefined), [])
})

test("client IP prefers Vercel's header and takes the first entry", () => {
  const headers: Record<string, string> = {
    "x-vercel-forwarded-for": "203.0.113.9",
    "x-forwarded-for": "198.51.100.1, 10.0.0.1",
  }
  assert.equal(clientIpFrom((n) => headers[n]), "203.0.113.9")
  assert.equal(clientIpFrom((n) => ({ "x-forwarded-for": "198.51.100.1, 10.0.0.1" })[n]), "198.51.100.1")
  assert.equal(clientIpFrom((n) => ({ "x-forwarded-for": "garbage" })[n]), null)
  assert.equal(clientIpFrom(() => null), null)
})

test("safeRedirectPath allows only same-site paths", () => {
  assert.equal(safeRedirectPath("/trips?range=week"), "/trips?range=week")
  assert.equal(safeRedirectPath(undefined), "/home")
  for (const bad of ["//evil.example", "/\\evil.example", "https://evil.example", "evil.example", "/x\nLocation: y", ""]) {
    assert.equal(safeRedirectPath(bad), "/home", bad)
  }
})
