import type { NextRequest } from "next/server"
import { NextResponse } from "next/server"

import { fetchOlaServer } from "@/lib/ola-maps/client"
import { createClient } from "@/lib/supabase/server"

const OLA_ORIGIN = "https://api.olamaps.io"

function rewriteNestedUrls(value: unknown, origin: string): unknown {
  if (typeof value === "string" && value.startsWith(OLA_ORIGIN)) {
    const clean = value.replace(/[?&]api_key=[^&]*/g, "")
    const encoded = encodeURIComponent(clean)
      .replace(/%7B/gi, "{")
      .replace(/%7D/gi, "}")
    return `${origin}/api/maps/tile?target=${encoded}`
  }
  if (Array.isArray(value)) {
    return value.map((item) => rewriteNestedUrls(item, origin))
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = rewriteNestedUrls(v, origin)
    }
    return out
  }
  return value
}

export async function GET(req: NextRequest) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const sp = req.nextUrl.searchParams
  const provider = sp.get("provider")

  // Fallback Stadia proxy (keeps Stadia API key server-side too).
  if (provider === "stadia") {
    const variant = sp.get("variant") === "alidade_smooth" ? "alidade_smooth" : "alidade_smooth_dark"
    const z = Number(sp.get("z"))
    const x = Number(sp.get("x"))
    const y = Number(sp.get("y"))
    if (!Number.isInteger(z) || !Number.isInteger(x) || !Number.isInteger(y)) {
      return NextResponse.json({ error: "Invalid tile coords" }, { status: 400 })
    }
    const stadiaKey =
      process.env.STADIA_MAPS_API_KEY?.trim() ||
      process.env.NEXT_PUBLIC_STADIA_MAPS_API_KEY?.trim()
    if (!stadiaKey) {
      return NextResponse.json({ error: "Stadia key not configured" }, { status: 503 })
    }
    const upstream = `https://tiles.stadiamaps.com/tiles/${variant}/${z}/${x}/${y}.png?api_key=${encodeURIComponent(stadiaKey)}`
    const tileRes = await fetch(upstream)
    if (!tileRes.ok) {
      return new NextResponse(null, { status: tileRes.status })
    }
    const buf = await tileRes.arrayBuffer()
    return new NextResponse(buf, {
      status: 200,
      headers: {
        "Content-Type": tileRes.headers.get("content-type") || "image/png",
        "Cache-Control": "private, max-age=3600",
      },
    })
  }

  // Ola Maps server proxy for TileJSON, vector tiles (.pbf), glyphs, and sprites.
  const target = sp.get("target")
  if (!target || !target.startsWith(`${OLA_ORIGIN}/`)) {
    return NextResponse.json({ error: "Invalid target URL" }, { status: 400 })
  }

  try {
    const res = await fetchOlaServer(target)
    if (!res.ok) {
      return new NextResponse(null, { status: res.status })
    }

    const contentType = res.headers.get("content-type") || "application/octet-stream"
    if (contentType.includes("application/json")) {
      const json = (await res.json()) as unknown
      return NextResponse.json(rewriteNestedUrls(json, req.nextUrl.origin), {
        headers: {
          "Cache-Control": "private, max-age=300",
        },
      })
    }

    const buf = await res.arrayBuffer()
    return new NextResponse(buf, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Cache-Control": "private, max-age=3600",
      },
    })
  } catch {
    return new NextResponse(null, { status: 502 })
  }
}
