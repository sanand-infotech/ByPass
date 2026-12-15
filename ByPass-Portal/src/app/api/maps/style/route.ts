import type { NextRequest } from "next/server"
import { NextResponse } from "next/server"

import { fetchOlaServer, hasOlaMapsCredentials, mapProvider } from "@/lib/ola-maps/client"
import { createClient } from "@/lib/supabase/server"

const OLA_ORIGIN = "https://api.olamaps.io"

function toProxyUrl(raw: string, origin: string): string {
  const clean = raw.replace(/[?&]api_key=[^&]*/g, "")
  const encoded = encodeURIComponent(clean)
    .replace(/%7B/gi, "{")
    .replace(/%7D/gi, "}")
  return `${origin}/api/maps/tile?target=${encoded}`
}

function rewriteOlaUrls(value: unknown, origin: string): unknown {
  if (typeof value === "string") {
    if (value.startsWith(OLA_ORIGIN)) {
      return toProxyUrl(value, origin)
    }
    return value
  }
  if (Array.isArray(value)) {
    return value.map((item) => rewriteOlaUrls(item, origin))
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = rewriteOlaUrls(v, origin)
    }
    return out
  }
  return value
}

function buildFallbackStyle(theme: "dark" | "light", origin: string) {
  const hasStadia = Boolean(
    process.env.STADIA_MAPS_API_KEY?.trim() ||
      process.env.NEXT_PUBLIC_STADIA_MAPS_API_KEY?.trim()
  )

  const stadiaVariant = theme === "dark" ? "alidade_smooth_dark" : "alidade_smooth"
  const tileTemplate = hasStadia
    ? `${origin}/api/maps/tile?provider=stadia&variant=${stadiaVariant}&z={z}&x={x}&y={y}`
    : "https://tile.openstreetmap.org/{z}/{x}/{y}.png"

  return {
    version: 8,
    sources: {
      "fallback-raster": {
        type: "raster",
        tiles: [tileTemplate],
        tileSize: 256,
        attribution: hasStadia
          ? "© Stadia Maps © OpenStreetMap contributors"
          : "© OpenStreetMap contributors",
      },
    },
    layers: [
      {
        id: "background",
        type: "background",
        paint: {
          "background-color": theme === "dark" ? "#131620" : "#eef2f6",
        },
      },
      {
        id: "fallback-tiles",
        type: "raster",
        source: "fallback-raster",
        minzoom: 0,
        maxzoom: 20,
      },
    ],
  }
}

export async function GET(req: NextRequest) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const theme = req.nextUrl.searchParams.get("theme") === "light" ? "light" : "dark"
  const origin = req.nextUrl.origin
  const styleName = theme === "dark" ? "default-dark-standard" : "default-light-standard"

  // Stadia (worldwide) basemap whenever it is the map provider: Ola's tiles are empty outside India.
  if (mapProvider() === "stadia") {
    return NextResponse.json(buildFallbackStyle(theme, origin), {
      headers: { "X-Map-Provider": "stadia", "Cache-Control": "private, max-age=120" },
    })
  }

  if (!hasOlaMapsCredentials()) {
    return NextResponse.json(buildFallbackStyle(theme, origin), {
      headers: {
        "X-Map-Provider": "fallback",
        "X-Map-Notice": "Set OLA_MAPS_API_KEY on server | fallback basemap active",
      },
    })
  }

  try {
    const res = await fetchOlaServer(`/tiles/vector/v1/styles/${styleName}/style.json`)
    if (res.ok) {
      const styleJson = (await res.json()) as Record<string, unknown>
      const rawLayers = Array.isArray(styleJson.layers) ? styleJson.layers : null
      const sanitizedStyle = rawLayers
        ? {
            ...styleJson,
            layers: rawLayers.filter((layer) => {
              if (!layer || typeof layer !== "object") return false
              const l = layer as { id?: unknown; "source-layer"?: unknown }
              return l.id !== "3d_model_data" && l["source-layer"] !== "3d_model"
            }),
          }
        : styleJson

      const proxied = rewriteOlaUrls(sanitizedStyle, origin)
      return NextResponse.json(proxied, {
        headers: {
          "X-Map-Provider": "ola-maps",
          "Cache-Control": "private, max-age=120",
        },
      })
    }

    const notice =
      res.status === 401 || res.status === 403
        ? `Ola Maps rejected server API key (${res.status}) | fallback basemap active`
        : `Ola Maps error (${res.status}) | fallback basemap active`

    return NextResponse.json(buildFallbackStyle(theme, origin), {
      headers: {
        "X-Map-Provider": "fallback",
        "X-Map-Notice": notice,
      },
    })
  } catch {
    return NextResponse.json(buildFallbackStyle(theme, origin), {
      headers: {
        "X-Map-Provider": "fallback",
        "X-Map-Notice": "Ola Maps unreachable | fallback basemap active",
      },
    })
  }
}
