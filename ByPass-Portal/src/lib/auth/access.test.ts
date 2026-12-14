import assert from "node:assert/strict"
import { test } from "node:test"

import {
  ACCESS_PRESETS,
  FEATURES,
  FEATURE_IDS,
  accessFromLegacy,
  accessRoleLabel,
  featureForPath,
  legacyFlagsFor,
  normalizeAccess,
  parseStoredAccess,
  resolveAccess,
} from "./access.ts"

const noFlags = { fullDispatch: false, fullDriver: false, fullVehicle: false, fullPassenger: false }

test("owner always has full access", () => {
  const a = resolveAccess({ isOwner: true, stored: { dispatch: "none", pay: "none" }, legacy: noFlags })
  for (const id of FEATURE_IDS) assert.equal(a[id], "edit", id)
})

test("users nobody has edited keep today's behaviour from the legacy switches", () => {
  const a = resolveAccess({ isOwner: false, stored: null, legacy: { ...noFlags, fullDispatch: true, fullPassenger: true } })
  assert.equal(a.dispatch, "edit")
  assert.equal(a.passengers, "edit")
  assert.equal(a.drivers, "view")
  assert.equal(a.vehicles, "view")
  assert.equal(a.pay, "view")
  assert.equal(a.support, "edit")
  assert.deepEqual(accessFromLegacy(null).dispatch, "view")
})

test("stored levels win per feature; junk is ignored; driver pay is capped at view for staff", () => {
  const a = resolveAccess({
    isOwner: false,
    stored: { dispatch: "none", drivers: "edit", pay: "edit", bogus: "edit", vehicles: "admin" },
    legacy: { ...noFlags, fullDispatch: true },
  })
  assert.equal(a.dispatch, "none")
  assert.equal(a.drivers, "edit")
  assert.equal(a.pay, "view")
  assert.equal(a.vehicles, "view", "invalid level falls back to legacy")
  assert.deepEqual(parseStoredAccess("nope"), {})
  assert.deepEqual(parseStoredAccess([1, 2]), {})
})

test("normalizeAccess fills missing features with none and caps pay", () => {
  const a = normalizeAccess({ dispatch: "edit", pay: "edit" })
  assert.equal(a.dispatch, "edit")
  assert.equal(a.pay, "view")
  assert.equal(a.billing, "none")
})

test("legacy switches stay in sync with the map", () => {
  const flags = legacyFlagsFor(normalizeAccess({ dispatch: "edit", drivers: "view", vehicles: "edit", passengers: "none" }))
  assert.deepEqual(flags, { fullDispatch: true, fullDriver: false, fullVehicle: true, fullPassenger: false })
})

test("console paths map to features", () => {
  assert.equal(featureForPath("/trips"), "dispatch")
  assert.equal(featureForPath("/trips/123"), "dispatch")
  assert.equal(featureForPath("/driver-verification"), "drivers")
  assert.equal(featureForPath("/revenue"), "billing")
  assert.equal(featureForPath("/payment-run"), "pay")
  assert.equal(featureForPath("/home"), null)
  assert.equal(featureForPath("/settings"), null)
  assert.equal(featureForPath("/tripsx"), null)
})

test("presets are complete, valid and distinct", () => {
  const seen = new Set<string>()
  for (const p of ACCESS_PRESETS) {
    for (const id of FEATURE_IDS) assert.ok(["none", "view", "edit"].includes(p.access[id]), `${p.id}.${id}`)
    assert.equal(p.access.pay === "edit", false, "staff presets never give pay edit")
    const key = JSON.stringify(p.access)
    assert.ok(!seen.has(key), `duplicate preset ${p.id}`)
    seen.add(key)
    assert.equal(accessRoleLabel(p.access), p.label)
  }
  assert.equal(accessRoleLabel(normalizeAccess({ dispatch: "edit" })), "Custom")
  assert.equal(FEATURES.length, FEATURE_IDS.length)
})
