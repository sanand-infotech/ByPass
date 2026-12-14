"use client"

import { OlaMap, type OlaMapMarker, type OlaMapPolyline } from "@/components/maps/ola-map"
import type { LatLon } from "@/lib/trips/suggestions"

const pin = (letter: string, color: string) =>
  `<div style="width:28px;height:28px;border-radius:9999px;background:${color};border:2.5px solid white;box-shadow:0 2px 6px rgba(0,0,0,.35);display:flex;align-items:center;justify-content:center;color:white;font-weight:700;font-size:12px;">${letter}</div>`

/** Pick-up and drop-off on a small map, joined by a dashed straight line. Loaded lazily by the trip form. */
export default function RoutePreview({ pickup, dropoff }: { pickup: LatLon | null; dropoff: LatLon | null }) {
  const markers: OlaMapMarker[] = []
  if (pickup) markers.push({ id: "pickup", lat: pickup.lat, lon: pickup.lon, width: 28, height: 28, html: pin("P", "#6d3aa6") })
  if (dropoff) markers.push({ id: "dropoff", lat: dropoff.lat, lon: dropoff.lon, width: 28, height: 28, html: pin("D", "#15803d") })
  const polylines: OlaMapPolyline[] =
    pickup && dropoff ? [{ id: "route", points: [pickup, dropoff], color: "#6d3aa6", width: 3, opacity: 0.8, dashed: true }] : []
  const points = [pickup, dropoff].filter((p): p is LatLon => p !== null)
  return (
    <OlaMap
      markers={markers}
      polylines={polylines}
      fitPoints={points}
      fitKey={points.map((p) => `${p.lat.toFixed(5)},${p.lon.toFixed(5)}`).join("|") || "empty"}
      className="h-full w-full"
    />
  )
}
