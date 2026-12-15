import { describe, test } from "node:test"
import assert from "node:assert/strict"

import {
  categoriesFor,
  cleanCategories,
  DEFAULT_ORG_PUSH_SETTINGS,
  preferencesView,
  pushDecision,
} from "./push-categories.ts"

describe("pushDecision", () => {
  test("org-disabled categories are skipped even when locked", () => {
    assert.equal(pushDecision("payments", { disabled: ["payments"], locked: ["payments"] }, []), "skip")
  })
  test("a muted category goes to the inbox only", () => {
    assert.equal(pushDecision("support", DEFAULT_ORG_PUSH_SETTINGS, ["support"]), "inbox_only")
  })
  test("locked categories are pushed even when muted", () => {
    assert.equal(pushDecision("trip_assigned", DEFAULT_ORG_PUSH_SETTINGS, ["trip_assigned"]), "push")
  })
  test("default is push", () => {
    assert.equal(pushDecision("open_trips", DEFAULT_ORG_PUSH_SETTINGS, []), "push")
  })
})

test("cleanCategories drops unknown keys and duplicates, keeps catalog order", () => {
  assert.deepEqual(cleanCategories(["payments", "bogus", "trip_assigned", "payments", 3]), ["trip_assigned", "payments"])
  assert.deepEqual(cleanCategories(null), [])
})

test("drivers see driver categories only, with org rules applied", () => {
  const keys = categoriesFor("driver").map((c) => c.key)
  assert.ok(keys.includes("support") && keys.includes("open_trips"))
  assert.ok(!keys.includes("dispatch_alerts") && !keys.includes("trip_progress"))

  const view = preferencesView("driver", { disabled: ["payments"], locked: ["trip_assigned"] }, ["support"])
  const byKey = new Map(view.map((v) => [v.key, v]))
  assert.equal(byKey.get("payments")?.enabled, false)
  assert.equal(byKey.get("trip_assigned")?.locked, true)
  assert.equal(byKey.get("support")?.muted, true)
})
