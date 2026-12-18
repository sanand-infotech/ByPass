import "server-only"

import type { SupabaseClient } from "@supabase/supabase-js"

import type { MobilityCtx } from "@/lib/mobility/server"
import { ACTIVE_STATUSES } from "@/lib/mobility/quick"
import { createAdminClient } from "@/lib/supabase/admin"

/**
 * Reading quick ride requests for /api/v1/mobility/requests. Read with the caller's session, so RLS decides what
 * they see (the requester and the assigned pilot only). The other person appears only through account_public and
 * vehicle_public: a name and a vehicle, never contact details.
 */

type Row = Record<string, unknown>

const COLUMNS =
  "id, kind, status, requester_id, pilot_id, vehicle_id, vehicle_type, pickup_name, drop_name, est_km, est_min, fare_paise, " +
  "wait_paise, payment_method, created_at, accepted_at, arrived_at, started_at, arrived_drop_at, completed_at, cancelled_at, " +
  "cancelled_by, cancel_reason"

export type QuickRequest = {
  id: number
  kind: string
  status: string
  pickup: { name: string; lat: number | null; lng: number | null }
  drop: { name: string; lat: number | null; lng: number | null }
  vehicleType: string
  estKm: number
  estMin: number
  farePaise: number
  waitPaise: number
  totalPaise: number
  paymentMethod: string
  createdAt: string
  acceptedAt: string | null
  arrivedAt: string | null
  startedAt: string | null
  completedAt: string | null
  cancelledAt: string | null
  cancelledBy: string | null
  cancelReason: string | null
  /** The caller asked for this trip. */
  isRequester: boolean
  /** The caller is the assigned pilot. */
  isPilot: boolean
  /** The other side: the pilot for the requester, the passenger (first name) for the pilot. */
  pilot: { id: string; name: string } | null
  passenger: { name: string } | null
  vehicle: { type: string; make: string; model: string; colour: string; registration: string } | null
  /** The pilot's live position, for the requester while the trip is on. */
  pilotPosition: { lat: number; lng: number; heading: number | null; updatedAt: string } | null
  /** Parcels: what and for whom, for the sender and the pilot. */
  parcel: {
    receiverName: string
    receiverPhone: string
    receiverEmail: string | null
    size: string
    weightKg: number
    contents: string
    notes: string | null
    pickupPhoto: boolean
    deliveryPhoto: boolean
  } | null
  /** The payment, once the trip is completed: due until the pilot marks it collected. */
  payment: { id: number; amountPaise: number; method: string; status: string; collectedAt: string | null } | null
}

export async function loadRequest(ctx: MobilityCtx, id: number): Promise<QuickRequest | null> {
  const { data, error } = await ctx.db.from("ride_requests").select(COLUMNS).eq("id", id).maybeSingle()
  if (error) throw error
  if (!data) return null
  const r = data as unknown as Row
  const pilotId = (r.pilot_id as string | null) ?? null
  const isRequester = r.requester_id === ctx.authUserId
  const isPilot = pilotId !== null && pilotId === ctx.authUserId
  const onTrip = ["accepted", "arrived_pickup", "in_progress", "arrived_drop"].includes(r.status as string)

  const [coords, people, vehicle, position, parcel, payment] = await Promise.all([
    ctx.db.from("request_coords").select("pickup_lat, pickup_lng, drop_lat, drop_lng").eq("id", id).maybeSingle(),
    pilotId
      ? ctx.db.from("account_public").select("id, name").in("id", [pilotId, r.requester_id as string])
      : Promise.resolve({ data: [] as Row[], error: null }),
    r.vehicle_id
      ? ctx.db.from("vehicle_public").select("vehicle_type, make, model, colour, registration").eq("id", r.vehicle_id as number).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    isRequester && onTrip && pilotId
      ? ctx.db.from("pilot_position").select("lat, lng, heading, updated_at").eq("account_id", pilotId).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    r.kind === "parcel"
      ? ctx.db
          .from("parcel_details")
          .select("receiver_name, receiver_phone, receiver_email, size, weight_kg, contents, notes, pickup_photo_path, delivery_photo_path")
          .eq("request_id", id)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    r.status === "completed"
      ? ctx.db.from("payments").select("id, amount_paise, method, status, collected_at").eq("request_id", id).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ])
  for (const q of [coords, people, vehicle, position, parcel, payment]) if (q.error) throw q.error
  const pd = parcel.data as Row | null
  const pay = payment.data as Row | null
  const c = coords.data as Row | null
  const byId = new Map(((people.data ?? []) as Row[]).map((p) => [p.id as string, p.name as string]))
  const v = vehicle.data as Row | null
  const pos = position.data as Row | null
  const requesterName = byId.get(r.requester_id as string)

  return {
    id: r.id as number,
    kind: r.kind as string,
    status: r.status as string,
    pickup: { name: r.pickup_name as string, lat: (c?.pickup_lat as number) ?? null, lng: (c?.pickup_lng as number) ?? null },
    drop: { name: r.drop_name as string, lat: (c?.drop_lat as number) ?? null, lng: (c?.drop_lng as number) ?? null },
    vehicleType: r.vehicle_type as string,
    estKm: Number(r.est_km),
    estMin: r.est_min as number,
    farePaise: r.fare_paise as number,
    waitPaise: (r.wait_paise as number) ?? 0,
    totalPaise: (r.fare_paise as number) + ((r.wait_paise as number) ?? 0),
    paymentMethod: r.payment_method as string,
    createdAt: r.created_at as string,
    acceptedAt: (r.accepted_at as string | null) ?? null,
    arrivedAt: (r.arrived_at as string | null) ?? null,
    startedAt: (r.started_at as string | null) ?? null,
    completedAt: (r.completed_at as string | null) ?? null,
    cancelledAt: (r.cancelled_at as string | null) ?? null,
    cancelledBy: (r.cancelled_by as string | null) ?? null,
    cancelReason: (r.cancel_reason as string | null) ?? null,
    isRequester,
    isPilot,
    pilot: pilotId && byId.has(pilotId) ? { id: pilotId, name: byId.get(pilotId)! } : null,
    passenger: isPilot && requesterName ? { name: requesterName.trim().split(/\s+/)[0] } : null,
    vehicle: v ? { type: v.vehicle_type as string, make: v.make as string, model: v.model as string, colour: v.colour as string, registration: v.registration as string } : null,
    pilotPosition: pos
      ? { lat: pos.lat as number, lng: pos.lng as number, heading: (pos.heading as number | null) ?? null, updatedAt: pos.updated_at as string }
      : null,
    parcel: pd
      ? {
          receiverName: pd.receiver_name as string,
          receiverPhone: pd.receiver_phone as string,
          receiverEmail: (pd.receiver_email as string | null) ?? null,
          size: pd.size as string,
          weightKg: Number(pd.weight_kg),
          contents: pd.contents as string,
          notes: (pd.notes as string | null) ?? null,
          pickupPhoto: !!pd.pickup_photo_path,
          deliveryPhoto: !!pd.delivery_photo_path,
        }
      : null,
    payment: pay
      ? {
          id: pay.id as number,
          amountPaise: pay.amount_paise as number,
          method: pay.method as string,
          status: pay.status as string,
          collectedAt: (pay.collected_at as string | null) ?? null,
        }
      : null,
  }
}

/** The caller's trip in progress: as requester, or as the assigned pilot. */
export async function activeRequest(ctx: MobilityCtx): Promise<QuickRequest | null> {
  const { data, error } = await ctx.db
    .from("ride_requests")
    .select("id")
    .or(`requester_id.eq.${ctx.authUserId},pilot_id.eq.${ctx.authUserId}`)
    .in("status", [...ACTIVE_STATUSES])
    .order("created_at", { ascending: false })
    .limit(1)
  if (error) throw error
  const id = (data?.[0]?.id as number | undefined) ?? null
  return id ? loadRequest(ctx, id) : null
}

/**
 * The receiver's tracking link: the portal's public /track page (Day 13) with the token, and the delivery code in the
 * #fragment (never sent to the server, so it isn't logged). NEXT_PUBLIC_SITE_URL wins over the request's own origin.
 */
export function trackingUrl(req: { nextUrl: { origin: string } }, token: string, dropOtp?: string): string {
  const base = (process.env.NEXT_PUBLIC_SITE_URL?.trim() || req.nextUrl.origin).replace(/\/+$/, "")
  return `${base}/track/parcel/${token}${dropOtp ? `#code=${dropOtp}` : ""}`
}

/** Service-role client on the mobility schema, for dispatch and the pilot counts (never sent to apps). */
/** Service-role storage (the mobility-trips bucket). Server only, like mobilityAdmin(). */
export function mobilityStorage(): SupabaseClient["storage"] | null {
  const admin = createAdminClient()
  return admin ? (admin as unknown as SupabaseClient).storage : null
}

export function mobilityAdmin(): SupabaseClient | null {
  const admin = createAdminClient()
  return admin ? ((admin as unknown as SupabaseClient).schema("mobility") as unknown as SupabaseClient) : null
}

/**
 * Offers the request to the nearest pilots straight away (the 5-second job would otherwise pick it up), then asks
 * the push service to send the offers. Best effort: a failure here leaves it to the job.
 */
export async function dispatchNow(requestId: number): Promise<number> {
  const db = mobilityAdmin()
  if (!db) return 0
  const { data, error } = await db.rpc("dispatch_request", { p_request_id: requestId })
  if (error) {
    console.error("[quick] dispatch failed", requestId, error.message)
    return 0
  }
  const kick = await db.rpc("push_kick")
  if (kick.error) console.error("[quick] push kick failed", kick.error.message)
  return Array.isArray(data) ? data.length : 0
}
