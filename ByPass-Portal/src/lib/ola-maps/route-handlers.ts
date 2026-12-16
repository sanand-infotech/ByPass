import { NextResponse } from "next/server"

import {
  olaAutocomplete,
  olaDirections,
  olaGeocode,
  olaReverseGeocode,
} from "@/lib/ola-maps/client"
import { createClient } from "@/lib/supabase/server"

async function requirePortalSession() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) {
    return { ok: false as const, res: NextResponse.json({ ok: false, error: { code: "unauthorized", message: "Authentication required" } }, { status: 401 }) }
  }
  return { ok: true as const, user }
}

export async function handleInternalGeocode(request: Request) {
  const auth = await requirePortalSession()
  if (!auth.ok) return auth.res

  const { searchParams } = new URL(request.url)
  const address = searchParams.get("address") ?? ""
  const language = searchParams.get("language") ?? "en"
  if (address.trim().length < 2) {
    return NextResponse.json(
      { ok: false, error: { code: "invalid_request", message: "address query parameter is required" } },
      { status: 400 }
    )
  }

  try {
    const results = await olaGeocode(address, { language, interactive: true })
    return NextResponse.json({ ok: true, data: results })
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: { code: "ola_maps_error", message: err instanceof Error ? err.message : "Geocoding failed" } },
      { status: 502 }
    )
  }
}

export async function handleInternalReverseGeocode(request: Request) {
  const auth = await requirePortalSession()
  if (!auth.ok) return auth.res

  const { searchParams } = new URL(request.url)
  const latRaw = searchParams.get("lat")
  const lngRaw = searchParams.get("lng") ?? searchParams.get("lon")
  const lat = latRaw !== null && latRaw.trim() !== "" ? Number(latRaw) : NaN
  const lng = lngRaw !== null && lngRaw.trim() !== "" ? Number(lngRaw) : NaN
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return NextResponse.json(
      { ok: false, error: { code: "invalid_request", message: "Valid lat and lng query parameters are required" } },
      { status: 400 }
    )
  }

  try {
    const results = await olaReverseGeocode(lat, lng)
    return NextResponse.json({ ok: true, data: results })
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: { code: "ola_maps_error", message: err instanceof Error ? err.message : "Reverse geocoding failed" } },
      { status: 502 }
    )
  }
}

export async function handleInternalAutocomplete(request: Request) {
  const auth = await requirePortalSession()
  if (!auth.ok) return auth.res

  const { searchParams } = new URL(request.url)
  const input = searchParams.get("input") ?? ""
  if (input.trim().length < 2) {
    return NextResponse.json({ ok: true, data: [] })
  }

  try {
    const results = await olaAutocomplete(input, { interactive: true })
    return NextResponse.json({ ok: true, data: results })
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: { code: "ola_maps_error", message: err instanceof Error ? err.message : "Autocomplete failed" } },
      { status: 502 }
    )
  }
}

export async function handleInternalDirections(request: Request) {
  const auth = await requirePortalSession()
  if (!auth.ok) return auth.res

  try {
    let origin: { lat: number; lon: number } | undefined
    let destination: { lat: number; lon: number } | undefined
    let waypoints: Array<{ lat: number; lon: number }> | undefined

    if (request.method === "GET") {
      const sp = new URL(request.url).searchParams
      const oLat = sp.get("originLat")
      const oLon = sp.get("originLon") ?? sp.get("originLng")
      const dLat = sp.get("destLat")
      const dLon = sp.get("destLon") ?? sp.get("destLng")
      if (oLat && oLon && dLat && dLon) {
        origin = { lat: Number(oLat), lon: Number(oLon) }
        destination = { lat: Number(dLat), lon: Number(dLon) }
      }
    } else {
      const body = (await request.json()) as {
        origin?: { lat: number; lon: number }
        destination?: { lat: number; lon: number }
        waypoints?: Array<{ lat: number; lon: number }>
      }
      origin = body.origin
      destination = body.destination
      waypoints = body.waypoints
    }

    if (
      !origin ||
      !destination ||
      !Number.isFinite(origin.lat) ||
      !Number.isFinite(origin.lon) ||
      !Number.isFinite(destination.lat) ||
      !Number.isFinite(destination.lon)
    ) {
      return NextResponse.json(
        {
          ok: false,
          error: {
            code: "invalid_request",
            message: "Valid origin and destination coordinates are required",
          },
        },
        { status: 400 }
      )
    }

    const result = await olaDirections(origin, destination, { waypoints })
    return NextResponse.json({ ok: true, data: result })
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: "ola_maps_error",
          message: err instanceof Error ? err.message : "Directions failed",
        },
      },
      { status: 502 }
    )
  }
}
