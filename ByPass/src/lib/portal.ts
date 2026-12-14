import "server-only"

import { createClient } from "@/lib/supabase/server"

/**
 * Calls the ByPass portal's platform API (/api/v1/platform/*) as the signed-in user.
 * The portal checks the API key, the session and platform_admins, and holds all the business
 * rules; this console only shows and submits. The API key never reaches the browser.
 */

export type PortalResult<T> = { ok: true; data: T } | { ok: false; status: number; code?: string; error: string }

export async function portal<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<PortalResult<T>> {
  // Read the session first: it makes every page that calls the portal per-request (never prerendered).
  const supabase = await createClient()
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) return { ok: false, status: 401, error: "Your session has ended. Sign in again." }

  const base = process.env.BYPASS_PORTAL_URL?.replace(/\/+$/, "")
  const key = process.env.BYPASS_PORTAL_API_KEY
  if (!base || !key) return { ok: false, status: 503, error: "The console is not configured (BYPASS_PORTAL_URL, BYPASS_PORTAL_API_KEY)." }

  try {
    const res = await fetch(`${base}/api/v1/platform${path}`, {
      method: init.method ?? "GET",
      headers: {
        "x-api-key": key,
        Authorization: `Bearer ${token}`,
        ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      cache: "no-store",
    })
    const json = (await res.json().catch(() => null)) as
      | { ok: true; data: T }
      | { ok: false; error?: { message?: string; code?: string } }
      | null
    if (res.ok && json && json.ok) return { ok: true, data: json.data }
    const err = json && !json.ok ? json.error : undefined
    return { ok: false, status: res.status, code: err?.code, error: err?.message ?? `The portal answered ${res.status}.` }
  } catch {
    return { ok: false, status: 502, error: "Could not reach the ByPass portal." }
  }
}

// ---- shapes returned by the platform API (see ByPass-Portal src/lib/platform/data.ts)

export type ServiceModel = "managed" | "portal_only"

export type PlatformOrg = {
  id: number
  name: string
  serviceModel: ServiceModel
  city: string | null
  timeZone: string | null
  createdAt: string
  owner: { name: string | null; email: string | null } | null
  counts: { drivers: number; passengers: number; tripsToday: number; tripsUpcoming: number }
}

export type TripStatus = "pending" | "started" | "pickedUp" | "dropping" | "droppedOff" | "completed" | "cancelled"

export type PlatformTrip = {
  id: number
  orgId: number
  orgName: string
  tripNumber: string | null
  date: string | null
  time: string | null
  status: TripStatus
  tripType: string | null
  pickup: string
  dropoff: string
  passenger: string | null
  driver: string | null
}

export type PlatformPerson = { id: number; name: string | null; mobile: string | null; isActive: boolean }
