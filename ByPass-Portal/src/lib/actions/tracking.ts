"use server"

import { randomBytes } from "node:crypto"
import { headers } from "next/headers"

import { describeDbError, isMissingTableError } from "@/lib/api/db-errors"
import { requireCurrentUser } from "@/lib/auth/current-user"
import { canControlDispatch } from "@/lib/auth/permissions"
import { createClient } from "@/lib/supabase/server"

/**
 * A link the passenger can open without an account to follow their ride. An
 * unexpired link for the trip is reused; a new one lasts until two days
 * after the trip date.
 */
export async function getTrackingLinkAction(tripId: number): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  const user = await requireCurrentUser()
  if (!user.orgId) return { ok: false, error: "Your account isn't linked to an organization." }
  if (!canControlDispatch(user)) return { ok: false, error: "You don't have permission to share trips." }
  if (!Number.isInteger(tripId) || tripId <= 0) return { ok: false, error: "Trip not found." }

  const supabase = await createClient()
  const { data: trip } = await supabase
    .from("trips")
    .select("id, trip_date, appointment_date, return_trip_date")
    .eq("org_id", user.orgId)
    .eq("id", tripId)
    .maybeSingle()
  if (!trip) return { ok: false, error: "Trip not found in your organization." }

  const h = await headers()
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000"
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https")
  const urlFor = (token: string) => `${proto}://${host}/track/${token}`

  const now = new Date().toISOString()
  const existing = await supabase
    .from("trip_tracking_links")
    .select("token")
    .eq("org_id", user.orgId)
    .eq("trip_id", tripId)
    .is("revoked_at", null)
    .gt("expires_at", now)
    .order("expires_at", { ascending: false })
    .limit(1)
  if (existing.error) {
    return { ok: false, error: isMissingTableError(existing.error) ? "Tracking links aren't enabled in this database yet (migration not applied)." : describeDbError(existing.error).message }
  }
  if (existing.data?.[0]) return { ok: true, url: urlFor(existing.data[0].token) }

  const lastDay = [trip.return_trip_date, trip.trip_date, trip.appointment_date].filter(Boolean).sort().pop() ?? now.slice(0, 10)
  const expires = new Date(`${lastDay.slice(0, 10)}T23:59:59Z`)
  expires.setUTCDate(expires.getUTCDate() + 2)
  if (expires.getTime() <= Date.now()) return { ok: false, error: "This trip is too far in the past to share." }

  const token = randomBytes(24).toString("base64url")
  const { error } = await supabase.from("trip_tracking_links").insert({
    org_id: user.orgId,
    trip_id: tripId,
    token,
    created_by: user.id,
    expires_at: expires.toISOString(),
  })
  if (error) return { ok: false, error: describeDbError(error).message }
  return { ok: true, url: urlFor(token) }
}
