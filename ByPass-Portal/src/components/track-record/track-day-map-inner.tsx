"use client"

import { useMemo } from "react"

import {
  OlaMap,
  type OlaMapCircle,
  type OlaMapMarker,
  type OlaMapPolyline,
} from "@/components/maps/ola-map"
import type { LatLon } from "@/lib/data/track-record"
import type { TimelineEntry } from "@/lib/track/day"
import type { DayStop } from "@/lib/track/stops"

/** Route colours, shared with the legend in the view. */
export const DAY_COLORS = {
  trip: "#16a34a",
  between: "#2563eb",
  break: "#d97706",
  stop: "#475569",
  pullOut: "#15803d",
  pullIn: "#b91c1c",
  live: "#2563eb",
  dayEdge: "#0f172a",
} as const

/** Stop pin colours by outcome, shared with the stop list. */
export const STOP_COLORS = {
  done: "#16a34a",
  late: "#d97706",
  arrived: "#2563eb",
  pending: "#ffffff",
  noShow: "#dc2626",
  cancelled: "#94a3b8",
} as const

export function stopTone(s: DayStop): keyof typeof STOP_COLORS {
  if (s.status === "cancelled") return "cancelled"
  if (s.status === "noShow") return "noShow"
  if ((s.status === "done" || s.status === "arrived") && (s.lateMinutes ?? 0) > 0) return "late"
  return s.status
}

/** Above this many time pins on the map at once, show dots only (times stay in each pin's popup). */
const MAX_TIME_LABELS = 40

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
}

function coordText(lat: number, lon: number) {
  return `${lat.toFixed(5)}, ${lon.toFixed(5)}`
}

/** A small dot on the route; with `time`, a chip beside it shows when the driver was there. */
function timeDot(color: string, time: string | null) {
  const chip = time
    ? `<span style="
        position:absolute;left:14px;top:50%;transform:translateY(-50%);white-space:nowrap;
        background:rgba(255,255,255,.95);color:#0f172a;border:1px solid ${color};border-radius:6px;
        padding:0 4px;font:600 10px/16px Mulish,sans-serif;box-shadow:0 1px 3px rgba(0,0,0,.25);
      ">${escapeHtml(time)}</span>`
    : ""
  return `<div style="position:relative;width:12px;height:12px;border-radius:9999px;background:white;
    border:3px solid ${color};box-shadow:0 1px 3px rgba(0,0,0,.4);box-sizing:border-box;">${chip}</div>`
}

function pin(label: string, bg: string, selected: boolean, wide = false, size = 24) {
  const h = selected ? size + 6 : size
  const w = wide ? h + 14 : h
  return `<div style="
    width:${w}px;height:${h}px;border-radius:9999px;background:${bg};
    border:2px solid white;box-shadow:0 2px 6px rgba(0,0,0,.4);box-sizing:border-box;
    display:flex;align-items:center;justify-content:center;
    color:white;font-weight:700;font-size:${selected ? 12 : 10}px;font-family:Mulish,sans-serif;letter-spacing:.02em;
    ${selected ? "outline:3px solid rgba(37,99,235,.45);" : ""}
  ">${label}</div>`
}

/** Numbered stop pin: rounded square for a pickup, circle for a drop-off, filled by outcome. */
function stopPin(s: DayStop, selected: boolean) {
  const tone = stopTone(s)
  const bg = STOP_COLORS[tone]
  const fg = tone === "pending" ? "#0f172a" : "#ffffff"
  const border = tone === "pending" ? "#334155" : "#ffffff"
  const size = selected ? 32 : 26
  return `<div style="
    width:${size}px;height:${size}px;border-radius:${s.kind === "pickup" ? "7px" : "9999px"};
    background:${bg};color:${fg};border:2px solid ${border};box-sizing:border-box;
    box-shadow:0 2px 6px rgba(0,0,0,.35);display:flex;align-items:center;justify-content:center;
    font:800 ${s.seq > 99 ? 9 : 11}px/1 Mulish,sans-serif;
    ${tone === "cancelled" ? "text-decoration:line-through;opacity:.8;" : ""}
    ${selected ? "outline:3px solid rgba(37,99,235,.5);outline-offset:1px;" : ""}
  ">${s.seq}</div>`
}

export const STOP_STATUS_TEXT: Record<DayStop["status"], string> = {
  done: "Completed",
  arrived: "Arrived (GPS)",
  pending: "Not reached",
  noShow: "No-show",
  cancelled: "Cancelled",
}

function stopPopup(s: DayStop, formatTime: (iso: string) => string) {
  const tone = stopTone(s)
  const chipBg = tone === "pending" ? "#e2e8f0" : STOP_COLORS[tone]
  const chipFg = tone === "pending" ? "#0f172a" : "#ffffff"
  const kind = s.kind === "pickup" ? "Pickup" : "Drop-off"
  const leg = s.leg === "return" ? " · return" : ""
  const sched = s.scheduledAt ? formatTime(s.scheduledAt) : "—"
  const arrived = s.arrivedAt
    ? `${formatTime(s.arrivedAt)}${s.arrivedSource === "gps" ? ` <span style="color:#64748b">(GPS)</span>` : ""}`
    : "—"
  const late =
    s.lateMinutes == null
      ? ""
      : s.lateMinutes === 0
        ? `<span style="color:#16a34a;font-weight:700">On time</span>`
        : `<span style="color:#d97706;font-weight:700">${s.lateMinutes} min late</span>`
  const addr = s.address
    ? `<div style="font-weight:800;font-size:13px;line-height:1.25">${escapeHtml(s.address.line1)}</div>${
        s.address.line2 ? `<div style="color:#64748b;font-size:11px">${escapeHtml(s.address.line2)}</div>` : ""
      }`
    : `<div style="font-weight:800;font-size:13px">${kind}</div>`
  return `<div style="font-family:Mulish,sans-serif;min-width:210px;max-width:260px;color:#0f172a">
    <div style="display:flex;align-items:center;gap:6px;margin-bottom:4px;font-size:11px;color:#64748b;font-weight:700">
      <span>#${s.seq} · ${kind}${leg}</span>
      <span style="margin-left:auto;background:${chipBg};color:${chipFg};border-radius:9999px;padding:1px 8px">${STOP_STATUS_TEXT[s.status]}</span>
    </div>
    ${addr}
    <div style="display:grid;grid-template-columns:auto 1fr;gap:2px 10px;margin-top:8px;font-size:12px">
      <span style="color:#64748b">Scheduled</span><span style="font-weight:700">${sched}</span>
      <span style="color:#64748b">Arrived</span><span style="font-weight:700">${arrived}</span>
      ${late ? `<span></span><span>${late}</span>` : ""}
    </div>
    <div style="border-top:1px solid #e2e8f0;margin-top:8px;padding-top:6px;font-size:11px;color:#475569">
      ${s.passengerName ? `${escapeHtml(s.passengerName)} · ` : ""}Trip ${escapeHtml(s.tripNumber)}${
        s.spaceType ? ` · ${escapeHtml(s.spaceType.toUpperCase())}` : ""
      }
      ${s.lat != null && s.lon != null ? `<div style="color:#94a3b8">${coordText(s.lat, s.lon)}</div>` : ""}
    </div>
  </div>`
}

export default function TrackDayMapInner({
  entries,
  selected,
  stops = [],
  selectedStop = null,
  live,
  formatTime,
  onSelect,
  onSelectStop,
}: {
  entries: TimelineEntry[]
  selected: number | null
  stops?: DayStop[]
  selectedStop?: string | null
  live: LatLon | null
  formatTime: (iso: string) => string
  onSelect: (index: number) => void
  onSelectStop?: (key: string) => void
}) {
  const focusing = selected != null || selectedStop != null

  const polylines = useMemo<OlaMapPolyline[]>(() => {
    const out: OlaMapPolyline[] = []
    entries.forEach((e, i) => {
      if (e.kind !== "drive" || e.path.length < 2) return
      const isSel = selected === i
      out.push({
        id: `drive-${i}`,
        points: e.path.map(([lat, lon]) => ({ lat, lon })),
        color: e.onBreak ? DAY_COLORS.break : e.tripId ? DAY_COLORS.trip : DAY_COLORS.between,
        width: isSel ? 6 : 4,
        opacity: selected == null || isSel ? 0.9 : 0.35,
        dashed: e.onBreak,
      })
    })
    return out
  }, [entries, selected])

  const markers = useMemo<OlaMapMarker[]>(() => {
    const out: OlaMapMarker[] = []

    // Time pins along each drive (drawn first so the bigger pins sit on top).
    const drives = entries
      .map((e, i) => ({ e, i }))
      .filter((x): x is { e: Extract<TimelineEntry, { kind: "drive" }>; i: number } => x.e.kind === "drive")
    const shown = selected == null ? drives : drives.filter((d) => d.i === selected)
    const markCount = shown.reduce((n, d) => n + (d.e.marks?.length ?? 0), 0)
    const withLabels = markCount <= MAX_TIME_LABELS && selectedStop == null
    for (const { e, i } of shown) {
      const color = e.onBreak ? DAY_COLORS.break : e.tripId ? DAY_COLORS.trip : DAY_COLORS.between
      const what = e.onBreak ? "On break" : e.tripId ? "On a trip" : "Between trips"
      ;(e.marks ?? []).forEach((m, k) => {
        const time = formatTime(m.at)
        out.push({
          id: `mark-${i}-${k}`,
          lat: m.lat,
          lon: m.lon,
          width: 12,
          height: 12,
          html: timeDot(color, withLabels ? time : null),
          popupHtml: `<strong>${escapeHtml(time)}</strong> · ${what}<br/>${escapeHtml(coordText(m.lat, m.lon))}`,
          onClick: () => onSelect(i),
        })
      })
    }

    // Where the day started and ended, with times.
    if (!focusing) {
      type Located = { lat: number; lon: number; at: string }
      const located: Located[] = entries.flatMap((e): Located[] =>
        e.kind === "drive"
          ? (e.marks ?? []).length
            ? [e.marks[0], e.marks[e.marks.length - 1]]
            : []
          : e.kind === "stop"
            ? [
                { lat: e.lat, lon: e.lon, at: e.start },
                { lat: e.lat, lon: e.lon, at: e.end },
              ]
            : e.kind === "pull" && e.lat != null && e.lon != null
              ? [{ lat: e.lat, lon: e.lon, at: e.at }]
              : []
      )
      if (located.length) {
        located.sort((a, b) => a.at.localeCompare(b.at))
        const first = located[0]
        const last = located[located.length - 1]
        out.push({
          id: "day-start",
          lat: first.lat,
          lon: first.lon,
          width: 38,
          height: 24,
          html: pin("S", DAY_COLORS.dayEdge, false, true),
          popupHtml: `<strong>First position</strong> ${escapeHtml(formatTime(first.at))}<br/>${escapeHtml(coordText(first.lat, first.lon))}`,
        })
        if (last !== first) {
          out.push({
            id: "day-end",
            lat: last.lat,
            lon: last.lon,
            width: 38,
            height: 24,
            html: pin("E", DAY_COLORS.dayEdge, false, true),
            popupHtml: `<strong>Last position</strong> ${escapeHtml(formatTime(last.at))}<br/>${escapeHtml(coordText(last.lat, last.lon))}`,
          })
        }
      }
    }

    // Stopped / on break, and pull out / in, from the GPS timeline.
    entries.forEach((e, i) => {
      const isSel = selected === i
      if (e.kind === "stop") {
        out.push({
          id: `stop-${i}`,
          lat: e.lat,
          lon: e.lon,
          width: isSel ? 24 : 18,
          height: isSel ? 24 : 18,
          html: pin(e.onBreak ? "B" : "", e.onBreak ? DAY_COLORS.break : DAY_COLORS.stop, isSel, false, 18),
          popupHtml: `<strong>${e.onBreak ? "Break" : "Stopped"} ${e.minutes} min</strong><br/>${escapeHtml(
            `${formatTime(e.start)} – ${formatTime(e.end)}`
          )}${e.label ? `<br/>${escapeHtml(e.label)}` : ""}<br/>${escapeHtml(coordText(e.lat, e.lon))}`,
          onClick: () => onSelect(i),
        })
      } else if (e.kind === "pull" && e.lat != null && e.lon != null) {
        const out_ = e.pullType === "pullOut"
        out.push({
          id: `pull-${i}`,
          lat: e.lat,
          lon: e.lon,
          width: (isSel ? 30 : 24) + 14,
          height: isSel ? 30 : 24,
          html: pin(out_ ? "OUT" : "IN", out_ ? DAY_COLORS.pullOut : DAY_COLORS.pullIn, isSel, true),
          popupHtml: `<strong>${out_ ? "Pull out" : "Pull in"}</strong> ${escapeHtml(formatTime(e.at))}${
            e.label ? `<br/>${escapeHtml(e.label)}` : ""
          }${e.odometer ? `<br/>Odometer ${escapeHtml(e.odometer)}` : ""}`,
          onClick: () => onSelect(i),
        })
      }
    })

    // Trip stops on top, numbered in the order of the day.
    for (const s of stops) {
      if (s.lat == null || s.lon == null) continue
      const isSel = selectedStop === s.key
      out.push({
        id: `tripstop-${s.key}`,
        lat: s.lat,
        lon: s.lon,
        width: isSel ? 32 : 26,
        height: isSel ? 32 : 26,
        html: stopPin(s, isSel),
        popupHtml: stopPopup(s, formatTime),
        onClick: onSelectStop ? () => onSelectStop(s.key) : undefined,
      })
    }
    return out
  }, [entries, selected, stops, selectedStop, focusing, formatTime, onSelect, onSelectStop])

  const circles = useMemo<OlaMapCircle[]>(
    () => (live ? [{ id: "live", lat: live.lat, lon: live.lon, color: DAY_COLORS.live, radius: 8, strokeColor: "#fff", strokeWidth: 2 }] : []),
    [live]
  )

  // Fit the whole day, or zoom to what was picked in the list.
  const fitPoints = useMemo<LatLon[]>(() => {
    const stop = selectedStop != null ? stops.find((s) => s.key === selectedStop) : null
    if (stop && stop.lat != null && stop.lon != null) return [{ lat: stop.lat, lon: stop.lon }]
    const pick = selected != null ? entries[selected] : null
    const of = (e: TimelineEntry): LatLon[] =>
      e.kind === "drive"
        ? e.path.map(([lat, lon]) => ({ lat, lon }))
        : e.kind === "stop"
          ? [{ lat: e.lat, lon: e.lon }]
          : e.kind === "pull" && e.lat != null && e.lon != null
            ? [{ lat: e.lat, lon: e.lon }]
            : []
    const stopPts = stops.flatMap((s) => (s.lat != null && s.lon != null ? [{ lat: s.lat, lon: s.lon }] : []))
    const pts = pick ? of(pick) : [...entries.flatMap(of), ...stopPts]
    return pts.length ? pts : live ? [live] : []
  }, [entries, selected, stops, selectedStop, live])

  return (
    <OlaMap
      markers={markers}
      polylines={polylines}
      circles={circles}
      fitPoints={fitPoints}
      fitKey={`${selectedStop ?? selected ?? "all"}-${entries.length}-${stops.length}`}
      openPopupId={selectedStop != null ? `tripstop-${selectedStop}` : null}
    />
  )
}
