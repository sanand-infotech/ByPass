import { test } from "node:test"
import assert from "node:assert/strict"

import { DEFAULT_TEMPLATES, NOTIFICATION_EVENTS, renderTemplate, SAMPLE_VARIABLES, smsSegments, unknownVariables } from "./templates.ts"

test("renderTemplate fills variables and blanks unknown ones", () => {
  assert.equal(renderTemplate("Hi {{ passenger_first_name }}, at {{pickup_time}}", { passenger_first_name: "Pat", pickup_time: "9:15 AM" }), "Hi Pat, at 9:15 AM")
  assert.equal(renderTemplate("Driver {{driver_first_name}} in {{vehicle}}", { driver_first_name: "Riley" }), "Driver Riley in ")
})

test("unknownVariables flags typos", () => {
  assert.deepEqual(unknownVariables("{{pickup_time}} {{pikup_time}} {{pikup_time}}"), ["pikup_time"])
})

test("every default template uses only known variables and fits a few SMS", () => {
  for (const { event } of NOTIFICATION_EVENTS) {
    for (const ch of ["sms", "email"] as const) {
      const t = DEFAULT_TEMPLATES[event][ch]
      assert.deepEqual(unknownVariables(t.body + (t.subject ?? "")), [], `${event}/${ch}`)
    }
    assert.ok(smsSegments(renderTemplate(DEFAULT_TEMPLATES[event].sms.body, SAMPLE_VARIABLES)).segments <= 2, event)
  }
})

test("smsSegments: GSM-7, extension characters and unicode", () => {
  assert.deepEqual(smsSegments("a".repeat(160)), { segments: 1, characters: 160, unicode: false })
  assert.equal(smsSegments("a".repeat(161)).segments, 2)
  assert.equal(smsSegments("€".repeat(80)).characters, 160)
  assert.deepEqual(smsSegments("Hi 👋"), { segments: 1, characters: 4, unicode: true })
  assert.equal(smsSegments("é".repeat(10)).unicode, false)
  assert.equal(smsSegments("").segments, 0)
})
