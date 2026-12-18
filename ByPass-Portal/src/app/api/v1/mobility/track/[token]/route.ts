import type { NextRequest } from "next/server"

import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"
import { mobilityAdmin } from "@/lib/mobility/quick-server"
import { MemoryRateLimiter } from "@/lib/security/rate-limit"

export async function OPTIONS() {
  return apiCorsPreflight()
}

const limiter = new MemoryRateLimiter()
const RULES = [
  { limit: 30, windowMs: 60_000 },
  { limit: 600, windowMs: 60 * 60_000 },
]

/**
 * The parcel receiver's tracking link (no sign-in: the 48-character token is the permission). Status, the pilot's
 * first name and vehicle, and the live position while the parcel is on its way; for 24 hours after it ends.
 * The delivery code is not here: it travels in the link's #fragment. Rate-limited per address.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "unknown"
  const hit = limiter.hit(`track:${ip}`, RULES)
  if (!hit.ok) return apiError("Too many requests. Try again in a minute.", 429, "rate_limited")
  const { token } = await params
  if (!/^[0-9a-f]{48}$/.test(token)) return apiError("This tracking link isn't valid.", 404, "not_found")
  const admin = mobilityAdmin()
  if (!admin) return apiError("The server isn't configured.", 500)
  const { data, error } = await admin.rpc("track_parcel", { p_token: token })
  if (error) throw error
  if (!data) return apiError("This tracking link isn't valid or has expired.", 404, "not_found")
  const t = data as Record<string, unknown> & { pilot_position: Record<string, unknown> | null; pilot: Record<string, unknown> | null }
  return apiOk({
    id: t.id,
    status: t.status,
    pickupName: t.pickup_name,
    dropName: t.drop_name,
    receiverName: t.receiver_name,
    size: t.size,
    createdAt: t.created_at,
    acceptedAt: t.accepted_at,
    startedAt: t.started_at,
    arrivedDropAt: t.arrived_drop_at,
    completedAt: t.completed_at,
    cancelledAt: t.cancelled_at,
    pilot: t.pilot,
    pilotPosition: t.pilot_position
      ? { lat: t.pilot_position.lat, lng: t.pilot_position.lng, heading: t.pilot_position.heading, updatedAt: t.pilot_position.updated_at }
      : null,
  })
}
