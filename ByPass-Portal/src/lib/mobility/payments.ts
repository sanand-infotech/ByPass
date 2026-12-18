import { z } from "zod"

/**
 * Payments (Day 12): the pilot collects cash or UPI, the payer sees it paid, the root console records corrections.
 * Free of server imports so it can be unit-tested; the database checks every change again under a row lock.
 */

export const PAY_METHODS = ["cash", "upi_qr"] as const
export type PayMethod = (typeof PAY_METHODS)[number]
export const PAYMENT_STATUSES = ["due", "collected", "disputed", "refunded", "waived"] as const
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number]

/**
 * Until pilots add their own UPI ID (and Razorpay replaces this), the Collect screen shows a SAMPLE QR. This address
 * uses the reserved example domain, so no UPI app can pay it: nobody's money goes anywhere by mistake.
 */
export const SAMPLE_UPI_ID = "sample-only@example"

/** A UPI deep link (NPCI `upi://pay`), the text inside the QR. Amount in rupees with 2 decimals. */
export function upiUri(p: { payeeVpa: string; payeeName: string; amountPaise: number; note: string }): string {
  const q = new URLSearchParams({
    pa: p.payeeVpa,
    pn: p.payeeName.slice(0, 50),
    am: (p.amountPaise / 100).toFixed(2),
    cu: "INR",
    tn: p.note.slice(0, 50),
  })
  return `upi://pay?${q.toString().replace(/\+/g, "%20")}`
}

/** "BP-000042": what the payer and support quote. */
export function receiptNumber(id: number): string {
  return `BP-${String(id).padStart(6, "0")}`
}

export const collectSchema = z.object({ method: z.enum(PAY_METHODS, { message: "Choose cash or UPI." }) })

export const historySchema = z.object({
  as: z.enum(["payer", "pilot"]).default("payer"),
  before: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(30),
})

// ------------------------------------------------------------------ earnings

export const EARNINGS_PERIODS = ["today", "week", "month"] as const
export type EarningsPeriod = (typeof EARNINGS_PERIODS)[number]

const IST_MS = 5.5 * 60 * 60 * 1000 // India has one time zone and no daylight saving

/** Start (inclusive) and end (exclusive) of today, this week (from Monday) or this month, in India time. */
export function earningsRange(period: EarningsPeriod, now: Date = new Date()): { from: Date; to: Date } {
  const ist = new Date(now.getTime() + IST_MS) // read the UTC fields as India's wall clock
  const y = ist.getUTCFullYear()
  const mo = ist.getUTCMonth()
  const d = ist.getUTCDate()
  let start: number
  let end: number
  if (period === "today") {
    start = Date.UTC(y, mo, d)
    end = Date.UTC(y, mo, d + 1)
  } else if (period === "week") {
    const sinceMonday = (ist.getUTCDay() + 6) % 7
    start = Date.UTC(y, mo, d - sinceMonday)
    end = Date.UTC(y, mo, d - sinceMonday + 7)
  } else {
    start = Date.UTC(y, mo, 1)
    end = Date.UTC(y, mo + 1, 1)
  }
  return { from: new Date(start - IST_MS), to: new Date(end - IST_MS) }
}

// ------------------------------------------------------------------ root console

/** What an admin may change a payment to (the same rules as mobility.admin_set_payment). */
export const ADMIN_NEXT: Record<PaymentStatus, PaymentStatus[]> = {
  due: ["collected", "waived", "disputed"],
  collected: ["refunded", "disputed"],
  disputed: ["collected", "refunded", "waived"],
  refunded: [],
  waived: [],
}

export const adminPaymentSchema = z.object({
  status: z.enum(["collected", "disputed", "refunded", "waived"], { message: "Choose what to record." }),
  note: z.string().trim().min(3, "Add a reason (at least 3 characters).").max(500, "Keep the reason under 500 characters."),
})

export const adminPaymentFilters = z.object({
  status: z.enum(PAYMENT_STATUSES).optional(),
  q: z.string().trim().max(80).optional(),
  before: z.coerce.number().int().positive().optional(),
})
