import { test } from "node:test"
import assert from "node:assert/strict"

import { readXlsxSheets } from "../import/xlsx.ts"
import { buildLedgerRows, ledgerTotals, ledgerWorkbook, sortLedger, type LedgerCalc, type LedgerRunItem, type LedgerTripInput } from "./ledger.ts"

const trip = (id: number, over: Partial<LedgerTripInput> = {}): LedgerTripInput => ({
  tripId: id,
  tripNumber: `UR-${id}`,
  tripDate: "2026-12-17",
  tripStatus: "completed",
  driverId: 1,
  driverName: "Eric",
  passengerName: "Pat",
  pickup: "88 Ikot Ekpene, Aba",
  dropoff: "18 Opobo Road, Aba",
  gpsMiles: 1.24,
  tripPayment: null,
  ...over,
})
const calc = (net: number, over: Partial<LedgerCalc> = {}): LedgerCalc => ({
  skipped: false,
  skipReason: null,
  distanceBilled: 1.24,
  grossAmount: net,
  netAmount: net,
  currency: "USD",
  ...over,
})
const item = (over: Partial<LedgerRunItem> = {}): LedgerRunItem => ({
  id: 9,
  periodId: 3,
  periodStatus: "generated",
  distanceBilled: 1.24,
  grossAmount: 20,
  adjustmentAmount: 5,
  netAmount: 25,
  isPaid: false,
  currency: "USD",
  ...over,
})

test("a finished trip without a pay run shows the live pay plus its bonus, not approved", () => {
  const [r] = buildLedgerRows([trip(1)], new Map([[1, calc(20)]]), new Map(), new Map([[1, 5]]))
  assert.equal(r.status, "not_approved")
  assert.equal(r.pay, 20)
  assert.equal(r.bonus, 5)
  assert.equal(r.total, 25)
  assert.equal(r.runItemId, null)
})

test("a trip with a pay line shows that line; status follows the period and paid flag", () => {
  const bonus = new Map([[1, 5]])
  const generated = buildLedgerRows([trip(1)], new Map([[1, calc(99)]]), new Map([[1, item()]]), bonus)[0]
  assert.equal(generated.status, "generated")
  assert.equal(generated.total, 25)
  assert.equal(generated.pay, 20)
  assert.equal(generated.runItemId, 9)
  const approved = buildLedgerRows([trip(1)], new Map(), new Map([[1, item({ periodStatus: "approved" })]]), bonus)[0]
  assert.equal(approved.status, "approved")
  const paid = buildLedgerRows([trip(1)], new Map(), new Map([[1, item({ periodStatus: "approved", isPaid: true })]]), bonus)[0]
  assert.equal(paid.status, "paid")
})

test("no pay profile: the trip is listed as not payable with the reason; unpaid cancellations are left out", () => {
  const rows = buildLedgerRows(
    [trip(1), trip(2, { tripStatus: "cancelled" })],
    new Map([
      [1, calc(0, { skipped: true, skipReason: "No payment profile matched this trip" })],
      [2, calc(0, { skipped: true, skipReason: "Cancelled trip is not payable under this profile" })],
    ]),
    new Map(),
    new Map()
  )
  assert.equal(rows.length, 1)
  assert.equal(rows[0].status, "not_payable")
  assert.match(rows[0].note ?? "", /No payment profile/)
})

test("sorting by any column, both directions, with a stable tie order", () => {
  const rows = buildLedgerRows(
    [trip(1, { driverName: "bob" }), trip(2, { driverName: "Ann" }), trip(3, { driverName: "carl" })],
    new Map([
      [1, calc(30)],
      [2, calc(10)],
      [3, calc(20)],
    ]),
    new Map(),
    new Map()
  )
  assert.deepEqual(sortLedger(rows, "driverName", "asc").map((r) => r.driverName), ["Ann", "bob", "carl"])
  assert.deepEqual(sortLedger(rows, "pay", "desc").map((r) => r.pay), [30, 20, 10])
  assert.deepEqual(sortLedger(rows, "status", "asc").map((r) => r.tripId), [1, 2, 3])
})

test("totals count trips, drivers, pay, bonus and what still needs approval", () => {
  const rows = buildLedgerRows(
    [trip(1), trip(2, { driverId: 2 })],
    new Map([
      [1, calc(20)],
      [2, calc(10)],
    ]),
    new Map([[2, item({ netAmount: 10, periodStatus: "approved" })]]),
    new Map([[1, 2.5]])
  )
  assert.deepEqual(ledgerTotals(rows), { trips: 2, drivers: 2, pay: 30, bonus: 2.5, total: 32.5, unapproved: 1, tripPayment: 0 })
})

test("the Excel export has the ledger columns, one row per trip and a total row", async () => {
  const rows = buildLedgerRows([trip(1)], new Map([[1, calc(20)]]), new Map(), new Map([[1, 5]]))
  const [sheet] = await readXlsxSheets(ledgerWorkbook(rows))
  assert.deepEqual(sheet.rows[0].slice(0, 6), ["Date", "Trip #", "Driver", "Passenger", "Pickup address", "Drop-off address"])
  assert.equal(sheet.rows[1][1], "UR-1")
  assert.equal(Number(sheet.rows[1][10]), 25)
  assert.equal(sheet.rows[2][0], "Total")
})

test("trip payment: sorts with unknown prices lowest, totals the known ones, and exports only when allowed", async () => {
  const rows = buildLedgerRows(
    [trip(1, { tripPayment: 57 }), trip(2, { tripPayment: null }), trip(3, { tripPayment: 113.14 })],
    new Map([
      [1, calc(14)],
      [2, calc(14)],
      [3, calc(14)],
    ]),
    new Map(),
    new Map()
  )
  assert.deepEqual(sortLedger(rows, "tripPayment", "desc").map((r) => r.tripId), [3, 1, 2])
  assert.deepEqual(sortLedger(rows, "tripPayment", "asc").map((r) => r.tripId), [2, 1, 3])
  assert.equal(ledgerTotals(rows).tripPayment, 170.14)

  const [withPay] = await readXlsxSheets(ledgerWorkbook(rows, true))
  assert.equal(withPay.rows[0][8], "Trip payment")
  assert.equal(Number(withPay.rows[1][8]), 57)
  const [without] = await readXlsxSheets(ledgerWorkbook(rows))
  assert.ok(!without.rows[0].includes("Trip payment"))
})

test("the Excel export shows distances in the organisation's unit (stored in miles)", async () => {
  const rows = buildLedgerRows([trip(1, { gpsMiles: 10 })], new Map([[1, calc(20)]]), new Map(), new Map())
  const [km] = await readXlsxSheets(ledgerWorkbook(rows, false, "km"))
  assert.equal(km.rows[0][6], "GPS km")
  assert.equal(Number(km.rows[1][6]), 16.09)
  const [mi] = await readXlsxSheets(ledgerWorkbook(rows, false, "mile"))
  assert.equal(mi.rows[0][6], "GPS mi")
  assert.equal(Number(mi.rows[1][6]), 10)
})
