"use client"

import { useMemo } from "react"

import { OlaMap, type OlaMapMarker } from "@/components/maps/ola-map"
import type { ScheduleTripItem } from "@/lib/data/schedule"
import type { LatLon } from "@/lib/ola-maps/types"

function numberMarkerHtml(n: number, selected: boolean) {
  const size = selected ? 34 : 28
  const bg = selected ? "#16a34a" : "#22c55e"
  const fontSize = selected ? 14 : 12
  return `<div style="
    width:${size}px;height:${size}px;border-radius:9999px;
    background:${bg};border:2.5px solid white;box-shadow:0 2px 6px rgba(0,0,0,.45);
    display:flex;align-items:center;justify-content:center;
    color:white;font-weight:700;font-size:${fontSize}px;font-family:Mulish,sans-serif;
  ">${n}</div>`
}

function dropMarkerHtml() {
  return `<div style="
    width:28px;height:28px;border-radius:9999px;background:#ef4444;
    border:2.5px solid white;box-shadow:0 2px 6px rgba(0,0,0,.45);
    display:flex;align-items:center;justify-content:center;
    color:white;font-weight:700;font-size:12px;font-family:Mulish,sans-serif;
  ">D</div>`
}

export default function ScheduleMapInner({
  trips,
  selectedTripId,
  onSelectTrip,
}: {
  trips: ScheduleTripItem[]
  selectedTripId: number | null
  onSelectTrip: (id: number) => void
}) {
  const selected = trips.find((t) => t.id === selectedTripId) ?? null

  const markers = useMemo<OlaMapMarker[]>(() => {
    const out: OlaMapMarker[] = []
    trips.forEach((t, i) => {
      if (t.pickupLat != null && t.pickupLon != null) {
        const isSel = t.id === selectedTripId
        out.push({
          id: `pickup-${t.id}`,
          lat: t.pickupLat,
          lon: t.pickupLon,
          width: isSel ? 34 : 28,
          height: isSel ? 34 : 28,
          html: numberMarkerHtml(i + 1, isSel),
          onClick: () => onSelectTrip(t.id),
        })
      }
    })
    if (selected?.dropLat != null && selected?.dropLon != null) {
      out.push({
        id: `drop-${selected.id}`,
        lat: selected.dropLat,
        lon: selected.dropLon,
        width: 28,
        height: 28,
        html: dropMarkerHtml(),
      })
    }
    return out
  }, [trips, selectedTripId, selected, onSelectTrip])

  const allPoints = useMemo<LatLon[]>(() => {
    const pts: LatLon[] = trips
      .filter((t) => t.pickupLat != null && t.pickupLon != null)
      .map((t) => ({ lat: t.pickupLat as number, lon: t.pickupLon as number }))
    if (selected?.dropLat != null && selected?.dropLon != null) {
      pts.push({ lat: selected.dropLat, lon: selected.dropLon })
    }
    return pts
  }, [trips, selected])

  const panPoint: LatLon | null =
    selected?.pickupLat != null && selected?.pickupLon != null
      ? { lat: selected.pickupLat, lon: selected.pickupLon }
      : selected?.dropLat != null && selected?.dropLon != null
        ? { lat: selected.dropLat, lon: selected.dropLon }
        : null

  return (
    <OlaMap
      markers={markers}
      fitPoints={allPoints}
      fitKey={trips.map((t) => t.id).join(",")}
      panTo={panPoint}
    />
  )
}
