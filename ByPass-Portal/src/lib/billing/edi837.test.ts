import { test } from "node:test"
import assert from "node:assert/strict"

import { build837P, claimIssues, claimServices, type Edi837Input } from "./edi837.ts"

const input: Edi837Input = {
  provider: {
    name: "Test Transport LLC",
    npi: "1234567893",
    taxId: "12-3456789",
    street: "1 Main St",
    city: "Springfield",
    state: "IL",
    zipcode: "62701",
    phone: "(217) 555-0100",
  },
  payer: { name: "E2E Medicaid", payerId: "MCD01" },
  controlNumber: 42,
  createdAt: new Date(Date.UTC(2026, 11, 12, 9, 5)),
  lines: [
    {
      tripNumber: "T-100",
      date: "2026-12-01",
      passengerName: "Pat Q Sample",
      memberId: "M123",
      dob: "1960-05-04",
      authorization: "AUTH9",
      spaceType: "wch",
      miles: 10,
      perMile: 2.5,
      fixed: 20,
    },
    { tripNumber: "T-101", date: "2026-12-02", passengerName: "Jo", memberId: null, dob: null, authorization: null, spaceType: "amb", miles: 0, perMile: 0, fixed: 0 },
  ],
}

test("services split the base trip and the mileage", () => {
  assert.deepEqual(claimServices(input.lines[0]), [
    { code: "A0130", charge: 20, units: 1 },
    { code: "S0215", charge: 25, units: 10 },
  ])
  assert.deepEqual(claimServices(input.lines[1]), [])
})

test("the interchange is well formed", () => {
  const out = build837P(input)
  const segs = out.trim().split("~\n").map((s) => s.replace(/~$/, ""))
  const isa = segs[0].split("*")
  assert.equal(isa.length, 17)
  assert.equal(segs[0].length, 105) // fixed-width ISA without the terminator
  assert.equal(isa[13], "000000042")
  assert.equal(isa[15], "T") // test interchange
  assert.ok(segs.includes("CLM*T-100*45***99:B:1*Y*A*Y*Y"))
  assert.ok(segs.includes("NM1*IL*1*SAMPLE*PAT Q****MI*M123"))
  assert.ok(segs.includes("DMG*D8*19600504*U"))
  assert.ok(segs.includes("REF*G1*AUTH9"))
  assert.ok(segs.includes("SV1*HC:S0215*25*UN*10***1"))
  assert.ok(!out.includes("T-101"), "unpriced trips are left out")
  // SE01 counts ST through SE.
  const st = segs.findIndex((s) => s.startsWith("ST*"))
  const se = segs.findIndex((s) => s.startsWith("SE*"))
  assert.equal(segs[se], `SE*${se - st + 1}*0001`)
  assert.equal(segs.at(-1), "IEA*1*000000042")
})

test("issues list what the payer will reject", () => {
  const issues = claimIssues(input)
  assert.ok(issues.some((i) => /member ID/.test(i)))
  assert.ok(issues.some((i) => /date of birth/.test(i)))
  assert.ok(issues.some((i) => /no charge/.test(i)))
  assert.ok(issues.some((i) => /Diagnosis/.test(i)))
  assert.ok(!issues.some((i) => /NPI|payer ID|address/.test(i)))
  const bare = claimIssues({ ...input, provider: { ...input.provider, npi: null, street: "" }, payer: { name: "X", payerId: null } })
  assert.ok(bare.some((i) => /NPI/.test(i)) && bare.some((i) => /payer ID/.test(i)) && bare.some((i) => /address/.test(i)))
})

test("separators in data never break segments", () => {
  const out = build837P({ ...input, lines: [{ ...input.lines[0], passengerName: "A*B~C D" }] })
  assert.ok(out.includes("NM1*IL*1*D*A B C****MI*M123"))
})
