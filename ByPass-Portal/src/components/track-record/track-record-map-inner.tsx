"use client"

import { useCallback, useEffect, useMemo, useRef } from "react"

import {
  OlaMap,
  type OlaMapCircle,
  type OlaMapMarker,
  type OlaMapPolyline,
} from "@/components/maps/ola-map"
import type { Crumb, LatLon } from "@/lib/data/track-record"
import { timeMarks } from "@/lib/track/day"

export type MapStop = { id: number; index: number; lat: number; lon: number; selected: boolean }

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

const timeFmt = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" })
/** Above this many time pins, show dots only (times stay in each pin's popup). */
const MAX_TIME_LABELS = 30

function timeChipHtml(time: string | null, edge: "start" | "end" | null) {
  const color = edge === "end" ? "#ef4444" : "#16a34a"
  const chip = time
    ? `<span style="position:absolute;left:14px;top:50%;transform:translateY(-50%);white-space:nowrap;
        background:rgba(255,255,255,.95);color:#0f172a;border:1px solid ${color};border-radius:6px;
        padding:0 4px;font:600 10px/16px Mulish,sans-serif;box-shadow:0 1px 3px rgba(0,0,0,.25);">${
          edge === "start" ? "Start " : edge === "end" ? "End " : ""
        }${time}</span>`
    : ""
  return `<div style="position:relative;width:12px;height:12px;border-radius:9999px;background:white;
    border:3px solid ${color};box-shadow:0 1px 3px rgba(0,0,0,.4);box-sizing:border-box;">${chip}</div>`
}

function dropMarkerHtml() {
  return `<div style="
    width:28px;height:28px;border-radius:9999px;background:#ef4444;
    border:2.5px solid white;box-shadow:0 2px 6px rgba(0,0,0,.45);
    display:flex;align-items:center;justify-content:center;
    color:white;font-weight:700;font-size:12px;font-family:Mulish,sans-serif;
  ">D</div>`
}

export default function TrackRecordMapInner({
  stops,
  drop,
  route,
  plannedRoute = [],
  live,
  onSelectTrip,
}: {
  stops: MapStop[]
  drop: LatLon | null
  route: Crumb[]
  plannedRoute?: LatLon[]
  live: LatLon | null
  onSelectTrip: (id: number) => void
}) {
  const onSelectTripRef = useRef(onSelectTrip)
  useEffect(() => {
    onSelectTripRef.current = onSelectTrip
  }, [onSelectTrip])

  const handleMarkerSelect = useCallback((id: number) => {
    onSelectTripRef.current(id)
  }, [])

  const markers = useMemo<OlaMapMarker[]>(() => {
    const out: OlaMapMarker[] = stops.map((s) => ({
      id: `stop-${s.id}`,
      lat: s.lat,
      lon: s.lon,
      width: s.selected ? 34 : 28,
      height: s.selected ? 34 : 28,
      html: numberMarkerHtml(s.index, s.selected),
      onClick: () => handleMarkerSelect(s.id),
    }))
    // When the driver was where along the recorded route.
    const marks = timeMarks(route, 2)
    const withLabels = marks.length <= MAX_TIME_LABELS
    marks.forEach((m, k) => {
      const time = timeFmt.format(new Date(m.at))
      const edge = k === 0 ? "start" : k === marks.length - 1 ? "end" : null
      out.push({
        id: `mark-${k}`,
        lat: m.lat,
        lon: m.lon,
        width: 12,
        height: 12,
        html: timeChipHtml(withLabels || edge ? time : null, edge),
        popupHtml: `<strong>${time}</strong>${edge ? ` · ${edge === "start" ? "first point" : "last point"}` : ""}<br/>${m.lat.toFixed(5)}, ${m.lon.toFixed(5)}`,
      })
    })
    if (drop) {
      out.push({
        id: "drop",
        lat: drop.lat,
        lon: drop.lon,
        width: 28,
        height: 28,
        html: dropMarkerHtml(),
      })
    }
    return out
  }, [stops, drop, route, handleMarkerSelect])

  const polylines = useMemo<OlaMapPolyline[]>(() => {
    const out: OlaMapPolyline[] = []
    if (route.length > 1) {
      out.push({
        id: "recorded-route",
        points: route,
        color: "#16a34a",
        width: 4,
        opacity: 0.9,
      })
    } else if (plannedRoute.length > 1) {
      out.push({
        id: "planned-route",
        points: plannedRoute,
        color: "#6d3aa6",
        width: 3.5,
        opacity: 0.75,
        dashed: true,
      })
    }
    return out
  }, [route, plannedRoute])

  const circles = useMemo<OlaMapCircle[]>(() => {
    const out: OlaMapCircle[] = []
    if (live && route.length === 0) {
      out.push({ id: "driver-live", lat: live.lat, lon: live.lon, color: "#2563eb", radius: 8 })
    }
    return out
  }, [route.length, live])

  const fitPoints = useMemo<LatLon[]>(() => {
    return [
      ...stops.map((s) => ({ lat: s.lat, lon: s.lon })),
      ...(drop ? [drop] : []),
      ...route,
      ...(route.length === 0 ? plannedRoute : []),
      ...(live ? [live] : []),
    ]
  }, [stops, drop, route, plannedRoute, live])

  const selectedStopId = stops.find((s) => s.selected)?.id ?? "none"

  return (
    <OlaMap
      markers={markers}
      polylines={polylines}
      circles={circles}
      fitPoints={fitPoints}
      fitKey={`${selectedStopId}-${route.length}-${plannedRoute.length}`}
    />
  )
}
