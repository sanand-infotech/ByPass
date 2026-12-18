import "server-only"

import type { MobilityCtx } from "@/lib/mobility/server"

import { receiptNumber } from "./payments"

type Row = Record<string, unknown>

/** A payment as the payer or the pilot sees it: a receipt line. Commission only for the pilot. */
export type PaymentView = {
  id: number
  receiptNo: string
  /** payer or pilot: which side of it the caller is. */
  role: "payer" | "pilot"
  kind: "ride" | "parcel" | "shared"
  requestId: number | null
  bookingId: number | null
  rideId: number | null
  amountPaise: number
  commissionPaise: number | null
  netPaise: number | null
  method: string
  status: string
  /** Why ByPass refunded or waived it. */
  note: string | null
  createdAt: string
  collectedAt: string | null
  from: string | null
  to: string | null
  tripAt: string | null
  pilotName: string | null
  payerName: string | null
  vehicle: { description: string; registration: string } | null
}

const COLUMNS = "id, request_id, booking_id, payer_id, pilot_id, amount_paise, commission_paise, method, status, note, created_at, collected_at"

/** Builds receipts for payment rows the caller may read (RLS: payer, pilot or admin), with places and names. */
async function views(ctx: MobilityCtx, rows: Row[]): Promise<PaymentView[]> {
  if (!rows.length) return []
  const requestIds = rows.map((r) => r.request_id).filter((v): v is number => typeof v === "number")
  const bookingIds = rows.map((r) => r.booking_id).filter((v): v is number => typeof v === "number")
  const [requests, bookings] = await Promise.all([
    requestIds.length
      ? ctx.db.from("ride_requests").select("id, kind, pickup_name, drop_name, completed_at, vehicle_id").in("id", requestIds)
      : Promise.resolve({ data: [] as Row[], error: null }),
    bookingIds.length ? ctx.db.from("ride_bookings").select("id, ride_id").in("id", bookingIds) : Promise.resolve({ data: [] as Row[], error: null }),
  ])
  if (requests.error) throw requests.error
  if (bookings.error) throw bookings.error
  const rideIds = [...new Set(((bookings.data ?? []) as Row[]).map((b) => b.ride_id as number))]
  const rides = rideIds.length
    ? await ctx.db.from("scheduled_rides").select("id, from_name, to_name, depart_at, vehicle_id").in("id", rideIds)
    : { data: [] as Row[], error: null }
  if (rides.error) throw rides.error

  const reqBy = new Map(((requests.data ?? []) as Row[]).map((r) => [r.id as number, r]))
  const bookingBy = new Map(((bookings.data ?? []) as Row[]).map((b) => [b.id as number, b]))
  const rideBy = new Map(((rides.data ?? []) as Row[]).map((r) => [r.id as number, r]))
  const vehicleIds = [
    ...new Set([...reqBy.values(), ...rideBy.values()].map((r) => r.vehicle_id).filter((v): v is number => typeof v === "number")),
  ]
  const peopleIds = [...new Set(rows.flatMap((r) => [r.payer_id as string, r.pilot_id as string]))]
  const [vehicles, people] = await Promise.all([
    vehicleIds.length
      ? ctx.db.from("vehicle_public").select("id, make, model, colour, registration").in("id", vehicleIds)
      : Promise.resolve({ data: [] as Row[], error: null }),
    ctx.db.from("account_public").select("id, name").in("id", peopleIds),
  ])
  if (vehicles.error) throw vehicles.error
  if (people.error) throw people.error
  const vehicleBy = new Map(((vehicles.data ?? []) as Row[]).map((v) => [v.id as number, v]))
  const nameBy = new Map(((people.data ?? []) as Row[]).map((p) => [p.id as string, (p.name as string | null) ?? null]))

  return rows.map((p) => {
    const req = typeof p.request_id === "number" ? reqBy.get(p.request_id) : undefined
    const booking = typeof p.booking_id === "number" ? bookingBy.get(p.booking_id) : undefined
    const ride = booking ? rideBy.get(booking.ride_id as number) : undefined
    const v = vehicleBy.get(((req ?? ride)?.vehicle_id as number | undefined) ?? -1)
    const role = p.pilot_id === ctx.authUserId ? "pilot" : "payer"
    const amount = p.amount_paise as number
    const commission = (p.commission_paise as number | null) ?? 0
    const status = p.status as string
    return {
      id: p.id as number,
      receiptNo: receiptNumber(p.id as number),
      role,
      kind: ride ? "shared" : req?.kind === "parcel" ? "parcel" : "ride",
      requestId: (p.request_id as number | null) ?? null,
      bookingId: (p.booking_id as number | null) ?? null,
      rideId: ride ? (ride.id as number) : null,
      amountPaise: amount,
      commissionPaise: role === "pilot" ? commission : null,
      netPaise: role === "pilot" ? amount - commission : null,
      method: p.method as string,
      status,
      note: status === "refunded" || status === "waived" ? ((p.note as string | null) ?? null) : null,
      createdAt: p.created_at as string,
      collectedAt: (p.collected_at as string | null) ?? null,
      from: ((req?.pickup_name ?? ride?.from_name) as string | undefined) ?? null,
      to: ((req?.drop_name ?? ride?.to_name) as string | undefined) ?? null,
      tripAt: ((req?.completed_at ?? ride?.depart_at) as string | undefined) ?? null,
      pilotName: nameBy.get(p.pilot_id as string) ?? null,
      payerName: nameBy.get(p.payer_id as string) ?? null,
      vehicle: v
        ? { description: [v.colour, v.make, v.model].filter(Boolean).join(" "), registration: (v.registration as string) ?? "" }
        : null,
    }
  })
}

/** The caller's payments as payer or as pilot, newest first, `before` an id for the next page. */
export async function listPayments(ctx: MobilityCtx, as: "payer" | "pilot", before: number | undefined, limit: number) {
  let q = ctx.db
    .from("payments")
    .select(COLUMNS)
    .eq(as === "pilot" ? "pilot_id" : "payer_id", ctx.authUserId)
    .order("id", { ascending: false })
    .limit(limit)
  if (before) q = q.lt("id", before)
  const { data, error } = await q
  if (error) throw error
  const rows = (data ?? []) as Row[]
  return { payments: await views(ctx, rows), nextBefore: rows.length === limit ? (rows[rows.length - 1].id as number) : null }
}

/** One payment (receipt), or null if it doesn't exist or isn't the caller's. */
export async function getPayment(ctx: MobilityCtx, id: number): Promise<PaymentView | null> {
  const { data, error } = await ctx.db.from("payments").select(COLUMNS).eq("id", id).maybeSingle()
  if (error) throw error
  if (!data) return null
  const row = data as Row
  if (row.payer_id !== ctx.authUserId && row.pilot_id !== ctx.authUserId) return null
  return (await views(ctx, [row]))[0]
}
