import { test } from "node:test"
import assert from "node:assert/strict"

import { hasStandardSource, missingStandardSources } from "./standard-sources.ts"

test("both standard sources are offered to an org that has neither", () => {
  assert.deepEqual(missingStandardSources(["DHL", null]).map((s) => s.name), ["Company Paid", "Private Pay"])
})

test("existing names match whatever their spelling", () => {
  assert.equal(hasStandardSource(["Company Paid"], "company"), true)
  assert.equal(hasStandardSource(["company-paid (employees)"], "company"), true)
  assert.equal(hasStandardSource(["private-pay"], "private_pay"), true)
  assert.equal(hasStandardSource(["Private Pay (cash)"], "private_pay"), true)
  assert.deepEqual(missingStandardSources(["Company paid", "Private pay"]), [])
})

test("similar but different names do not count", () => {
  assert.equal(hasStandardSource(["Company"], "company"), false)
  assert.equal(hasStandardSource(["Private"], "private_pay"), false)
})

test("neither standard source needs an authorization number", () => {
  const [company, pp] = missingStandardSources([])
  assert.equal(company.requiresAuthorization, false)
  assert.equal(pp.requiresAuthorization, false)
})
