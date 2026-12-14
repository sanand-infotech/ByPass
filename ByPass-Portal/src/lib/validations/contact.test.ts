import assert from "node:assert/strict"
import { test } from "node:test"

import {
  demoRequestFieldErrors,
  demoRequestSchema,
  isLikelySpam,
  readDemoRequest,
} from "./contact.ts"

const valid = {
  name: "  Morgan Lee ",
  email: " Morgan@Example.COM ",
  company: "Lakeside Transit",
  phone: "+1 (555) 010-2020",
  fleetSize: "11-25",
  message: "We run 18 vans across two counties.",
}

test("a complete request is trimmed and normalised", () => {
  const r = demoRequestSchema.parse(valid)
  assert.equal(r.name, "Morgan Lee")
  assert.equal(r.email, "morgan@example.com")
  assert.equal(r.phone, "+1 (555) 010-2020")
  assert.equal(r.fleetSize, "11-25")
})

test("phone, fleet size and message are optional and become null when blank", () => {
  const r = demoRequestSchema.parse({ ...valid, phone: " ", fleetSize: "", message: "" })
  assert.equal(r.phone, null)
  assert.equal(r.fleetSize, null)
  assert.equal(r.message, null)
})

test("bad email, short company, bad phone and unknown fleet size are field errors", () => {
  const res = demoRequestSchema.safeParse({
    ...valid,
    email: "not-an-email",
    company: "x",
    phone: "call me",
    fleetSize: "lots",
  })
  assert.equal(res.success, false)
  const errors = demoRequestFieldErrors(res.error!)
  assert.equal(errors.email, "Enter a valid work email.")
  assert.equal(errors.company, "Enter your company name.")
  assert.equal(errors.phone, "Enter a valid phone number.")
  assert.equal(errors.fleetSize, "Choose a fleet size.")
  assert.equal(errors.name, undefined)
})

test("over-long messages are rejected", () => {
  const res = demoRequestSchema.safeParse({ ...valid, message: "a".repeat(1501) })
  assert.equal(res.success, false)
})

test("readDemoRequest keeps text fields and blanks anything else", () => {
  const form = new Map<string, unknown>([
    ["name", "Morgan"],
    ["email", "m@example.com"],
    ["phone", new Blob(["x"])],
  ])
  const v = readDemoRequest((k) => form.get(k) ?? null)
  assert.equal(v.name, "Morgan")
  assert.equal(v.phone, "")
  assert.equal(v.company, "")
  assert.equal(v.website, "")
})

test("the honeypot field or a pile of links marks a request as spam", () => {
  assert.equal(isLikelySpam({ website: "", message: "Hello" }), false)
  assert.equal(isLikelySpam({ website: "https://spam.example", message: "" }), true)
  assert.equal(
    isLikelySpam({ website: "", message: "http://a.example http://b.example https://c.example" }),
    true
  )
  assert.equal(isLikelySpam({ website: "", message: "See https://our.example" }), false)
})
