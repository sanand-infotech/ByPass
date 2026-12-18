import type { NextRequest } from "next/server"

import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"
import { mobilityRoute, readBody } from "@/lib/mobility/handler"
import { availabilitySchema } from "@/lib/mobility/quick"
import { mobilityDbError } from "@/lib/mobility/server"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/** The pilot's current state (offline, online or on_trip) and switches, for the app to show on open. */
export async function GET(req: NextRequest) {
  return mobilityRoute(req, async (ctx) => {
    const [presence, profile] = await Promise.all([
      ctx.db.from("pilot_presence").select("state").eq("account_id", ctx.authUserId).maybeSingle(),
      ctx.db.from("pilot_profiles").select("quick_ride_enabled, parcels_enabled").eq("account_id", ctx.authUserId).maybeSingle(),
    ])
    if (presence.error) throw presence.error
    if (profile.error) throw profile.error
    if (!profile.data) return apiError("Finish your pilot setup first.", 403, "role_required")
    return apiOk({
      state: (presence.data?.state as string | undefined) ?? "offline",
      quickRide: profile.data.quick_ride_enabled ?? false,
      parcels: profile.data.parcels_enabled ?? false,
    })
  })
}

/**
 * Go online or offline, and switch Quick Ride and Parcels on or off. Online pilots must ping their position (RPC
 * mobility.ping, straight to Supabase) to be offered requests; 10 minutes without a ping takes them offline.
 */
export async function PATCH(req: NextRequest) {
  return mobilityRoute(req, async (ctx) => {
    const body = await readBody(req, availabilitySchema)
    if ("response" in body) return body.response
    const { data, error } = await ctx.db.rpc("set_availability", {
      p_online: body.data.online ?? null,
      p_quick_ride: body.data.quickRide ?? null,
      p_parcels: body.data.parcels ?? null,
      p_vehicle_id: null,
    })
    if (error) {
      if (error.message === "invalid_state") return apiError(error.details || "Finish the current trip first.", 409, "invalid_state")
      return mobilityDbError(error)
    }
    const { data: p, error: profileError } = await ctx.db
      .from("pilot_profiles")
      .select("quick_ride_enabled, parcels_enabled")
      .eq("account_id", ctx.authUserId)
      .maybeSingle()
    if (profileError) throw profileError
    return apiOk({ state: data as string, quickRide: p?.quick_ride_enabled ?? false, parcels: p?.parcels_enabled ?? false })
  })
}
