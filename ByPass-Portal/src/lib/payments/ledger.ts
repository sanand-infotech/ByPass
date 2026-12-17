// Driver Earnings trip ledger: one row per finished trip with the pay the app calculated, the bonus
// and the total, whether or not a pay run has been generated yet. Pure (relative imports only) so the
// unit tests load it directly; lib/data/earnings-ledger.ts feeds it.
//
// Where a trip's numbers come from:
// - It has a pay-run line: that line (it is what was approved or paid). Status comes from its period.
// - Otherwise: the live calculation from the pay profiles ("Not approved"), plus any bonus already added.

import { buildXlsx, type XlsxCell, type XlsxColumn } from "../export/xlsx-writer.ts"
import { DISTANCE_INFO, milesToUnit, type DistanceUnit } from "../metrics/units.ts"

const money = (n: number) => Math.round(n * 100) / 100

/** Trip statuses that can earn pay: finished trips, and cancellations the profile may pay. */
export const PAYABLE_TRIP_STATUSES = ["completed", "cancelled"] as const

export type LedgerStatus = "not_approved" | "generated" | "approved" | "paid" | "not_payable"

export const LEDGER_STATUS_LABEL: Record<LedgerStatus, string> = {
  not_approved: "Not approved",
  generated: "In a pay run",
  approved: "Approved",
  paid: "Paid",
  not_payable: "Not payable",
}

export type LedgerTripInput = {
  tripId: number
  tripNumber: string
  tripDate: string
  tripStatus: string
  driverId: number
  driverName: string
  passengerName: string
  pickup: string
  dropoff: string
  /** GPS miles the driver app recorded (both legs). */
  gpsMiles: number
  /** What the company is paid for the trip (office only); null when no price is known or not shown. */
  tripPayment: number | null
}

/** The live calculation for a trip without a pay-run line. */
export type LedgerCalc = {
  skipped: boolean
  skipReason: string | null
  distanceBilled: number
  grossAmount: number
  netAmount: number
  currency: string
}

/** A pay-run line already written for the trip. */
export type LedgerRunItem = {
  id: number
  periodId: number
  periodStatus: string
  distanceBilled: number
  grossAmount: number
  adjustmentAmount: number
  netAmount: number
  isPaid: boolean
  currency: string
}

export type LedgerRow = LedgerTripInput & {
  status: LedgerStatus
  /** Why the trip earns nothing (no pay profile, cancellation not paid...). */
  note: string | null
  currency: string
  /** Distance the pay is based on. */
  paidMiles: number
  /** Pay the app calculated, before the bonus. */
  pay: number
  bonus: number
  total: number
  runItemId: number | null
  periodId: number | null
}

export function buildLedgerRows(
  trips: readonly LedgerTripInput[],
  calcs: ReadonlyMap<number, LedgerCalc>,
  runItems: ReadonlyMap<number, LedgerRunItem>,
  bonusByTrip: ReadonlyMap<number, number>
): LedgerRow[] {
  const rows: LedgerRow[] = []
  for (const t of trips) {
    const item = runItems.get(t.tripId)
    const bonus = money(bonusByTrip.get(t.tripId) ?? 0)
    if (item) {
      const status: LedgerStatus = item.isPaid
        ? "paid"
        : item.periodStatus === "approved" || item.periodStatus === "paid" || item.periodStatus === "closed"
          ? "approved"
          : "generated"
      // The line's adjustment includes the bonus (and any guarantee top-up); pay is the rest.
      const total = money(item.netAmount)
      rows.push({
        ...t,
        status,
        note: null,
        currency: item.currency || "INR",
        paidMiles: item.distanceBilled,
        pay: money(total - bonus),
        bonus,
        total,
        runItemId: item.id,
        periodId: item.periodId,
      })
      continue
    }
    const calc = calcs.get(t.tripId)
    if (!calc || calc.skipped) {
      // A cancelled trip the profile doesn't pay is simply not part of the ledger.
      if (t.tripStatus === "cancelled") continue
      rows.push({
        ...t,
        status: "not_payable",
        note: calc?.skipReason ?? "No pay profile matched this trip",
        currency: calc?.currency || "INR",
        paidMiles: 0,
        pay: 0,
        bonus,
        total: bonus,
        runItemId: null,
        periodId: null,
      })
      continue
    }
    rows.push({
      ...t,
      status: "not_approved",
      note: null,
      currency: calc.currency || "INR",
      paidMiles: calc.distanceBilled,
      pay: money(calc.netAmount),
      bonus,
      total: money(calc.netAmount + bonus),
      runItemId: null,
      periodId: null,
    })
  }
  return rows
}

export type LedgerSortKey =
  | "tripDate"
  | "driverName"
  | "passengerName"
  | "pickup"
  | "dropoff"
  | "gpsMiles"
  | "tripPayment"
  | "pay"
  | "bonus"
  | "total"
  | "status"

export type SortDir = "asc" | "desc"

const STATUS_ORDER: Record<LedgerStatus, number> = { not_payable: 0, not_approved: 1, generated: 2, approved: 3, paid: 4 }

/** Rows sorted by a column; ties fall back to date then trip number, so the order is stable. */
export function sortLedger(rows: readonly LedgerRow[], key: LedgerSortKey, dir: SortDir): LedgerRow[] {
  const sign = dir === "asc" ? 1 : -1
  // An unknown trip payment sorts below every known one.
  const value = (r: LedgerRow): string | number =>
    key === "status" ? STATUS_ORDER[r.status] : key === "tripPayment" ? (r.tripPayment ?? -Infinity) : r[key]
  return [...rows].sort((a, b) => {
    const va = value(a)
    const vb = value(b)
    const c =
      typeof va === "number" && typeof vb === "number"
        ? va === vb
          ? 0
          : va - vb
        : String(va).localeCompare(String(vb), undefined, { sensitivity: "base", numeric: true })
    if (c !== 0) return c * sign
    return a.tripDate.localeCompare(b.tripDate) || a.tripNumber.localeCompare(b.tripNumber, undefined, { numeric: true })
  })
}

export type LedgerTotals = {
  trips: number
  drivers: number
  pay: number
  bonus: number
  total: number
  unapproved: number
  /** Sum of the known trip payments. */
  tripPayment: number
}

export function ledgerTotals(rows: readonly LedgerRow[]): LedgerTotals {
  return {
    trips: rows.length,
    drivers: new Set(rows.map((r) => r.driverId)).size,
    pay: money(rows.reduce((s, r) => s + r.pay, 0)),
    bonus: money(rows.reduce((s, r) => s + r.bonus, 0)),
    total: money(rows.reduce((s, r) => s + r.total, 0)),
    unapproved: rows.filter((r) => r.status === "not_approved" || r.status === "generated").length,
    tripPayment: money(rows.reduce((s, r) => s + (r.tripPayment ?? 0), 0)),
  }
}

/** Excel columns; the trip payment column only for people who may see what the company is paid. */
function ledgerColumns(withPayment: boolean, unit: DistanceUnit): XlsxColumn[] {
  const short = DISTANCE_INFO[unit].short
  return [
    { header: "Date", width: 12 },
    { header: "Trip #", width: 14 },
    { header: "Driver", width: 22 },
    { header: "Passenger", width: 22 },
    { header: "Pickup address", width: 40 },
    { header: "Drop-off address", width: 40 },
    { header: `GPS ${short}`, width: 11, money: true },
    { header: `Paid ${short}`, width: 11, money: true },
    ...(withPayment ? [{ header: "Trip payment", width: 14, money: true }] : []),
    { header: "Calculated pay", width: 15, money: true },
    { header: "Bonus", width: 11, money: true },
    { header: "Total", width: 12, money: true },
    { header: "Status", width: 14 },
    { header: "Note", width: 30 },
  ]
}

/** Distances are stored in miles; the sheet shows them in the organisation's unit. */
export function ledgerSheetRows(rows: readonly LedgerRow[], withPayment = false, unit: DistanceUnit = "km"): XlsxCell[][] {
  const body: XlsxCell[][] = rows.map((r) => [
    r.tripDate,
    r.tripNumber,
    r.driverName,
    r.passengerName,
    r.pickup,
    r.dropoff,
    money(milesToUnit(r.gpsMiles, unit)),
    money(milesToUnit(r.paidMiles, unit)),
    ...(withPayment ? [r.tripPayment] : []),
    r.pay,
    r.bonus,
    r.total,
    LEDGER_STATUS_LABEL[r.status],
    r.note ?? "",
  ])
  const t = ledgerTotals(rows)
  if (rows.length) {
    body.push([
      "Total",
      `${t.trips} trips`,
      `${t.drivers} drivers`,
      "",
      "",
      "",
      null,
      null,
      ...(withPayment ? [t.tripPayment] : []),
      t.pay,
      t.bonus,
      t.total,
      "",
      "",
    ])
  }
  return body
}

/** The ledger as an Excel workbook. */
export function ledgerWorkbook(rows: readonly LedgerRow[], withPayment = false, unit: DistanceUnit = "km"): Uint8Array {
  return buildXlsx("Driver earnings", ledgerColumns(withPayment, unit), ledgerSheetRows(rows, withPayment, unit))
}
