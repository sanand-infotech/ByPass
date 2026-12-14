// A driver's runs from pull-out / pull-in events: each pull-out paired with
// that driver's next pull-in, with odometer begin / end and the hours out.
// Pure (relative .ts imports only) so the unit tests can load it.

import { instant, localDate } from "../dates/zone.ts"

export type RunEvent = {
  driverId: number
  /** "pullOut" | "pullIn" (other values are ignored). */
  type: string
  /** Timestamp as stored. */
  time: string
  odometer: string | number | null
  vehicle?: string | null
}

export type DailyRun = {
  driverId: number
  /** Org-local yyyy-mm-dd of the pull-out (or of the pull-in for a run with no pull-out). */
  date: string
  vehicle: string | null
  pullOut: string | null
  pullIn: string | null
  odometerBegin: number | null
  odometerEnd: number | null
  /** End minus begin; null when either is missing or the readings don't make sense. */
  odometerMiles: number | null
  /** Minutes between pull-out and pull-in; null for an open or unmatched run. */
  minutes: number | null
}

/** Odometer readings are free text in the apps: "12,345", "12345.6", "". */
export function odometerValue(v: string | number | null | undefined): number | null {
  if (v == null || v === "") return null
  const n = typeof v === "number" ? v : Number(String(v).replace(/[,\s]/g, ""))
  return Number.isFinite(n) && n >= 0 ? n : null
}

const ms = (t: string) => instant(t) ?? 0

/**
 * Runs in time order. A pull-in without a pull-out still shows (so its
 * odometer isn't lost). `timeZone` decides which day a run belongs to.
 */
export function dailyRuns(events: RunEvent[], timeZone = "UTC"): DailyRun[] {
  const sorted = events
    .filter((e) => instant(e.time) != null && (e.type === "pullOut" || e.type === "pullIn"))
    .sort((a, b) => ms(a.time) - ms(b.time))
  const open = new Map<number, RunEvent>()
  const runs: DailyRun[] = []
  const make = (out: RunEvent | null, back: RunEvent | null): DailyRun => {
    const begin = odometerValue(out?.odometer)
    const end = odometerValue(back?.odometer)
    const diff = begin != null && end != null ? Math.round((end - begin) * 10) / 10 : null
    const minutes = out && back ? Math.round((ms(back.time) - ms(out.time)) / 60000) : null
    return {
      driverId: (out ?? back)!.driverId,
      date: localDate((out ?? back)!.time, timeZone) ?? (out ?? back)!.time.slice(0, 10),
      vehicle: out?.vehicle ?? back?.vehicle ?? null,
      pullOut: out?.time ?? null,
      pullIn: back?.time ?? null,
      odometerBegin: begin,
      odometerEnd: end,
      // A negative or implausible distance is a typo, not a run.
      odometerMiles: diff != null && diff >= 0 && diff < 2000 ? diff : null,
      minutes: minutes != null && minutes >= 0 ? minutes : null,
    }
  }
  for (const e of sorted) {
    if (e.type === "pullOut") {
      const prior = open.get(e.driverId)
      if (prior) runs.push(make(prior, null))
      open.set(e.driverId, e)
    } else {
      const out = open.get(e.driverId) ?? null
      runs.push(make(out, e))
      open.delete(e.driverId)
    }
  }
  for (const out of open.values()) runs.push(make(out, null))
  return runs.sort((a, b) => ms(a.pullOut ?? a.pullIn ?? "") - ms(b.pullOut ?? b.pullIn ?? ""))
}

export type RunTotals = { runs: number; minutes: number; odometerMiles: number }

/** Hours and odometer miles per driver. */
export function runTotals(runs: DailyRun[]): Map<number, RunTotals> {
  const out = new Map<number, RunTotals>()
  for (const r of runs) {
    const t = out.get(r.driverId) ?? { runs: 0, minutes: 0, odometerMiles: 0 }
    t.runs += 1
    t.minutes += r.minutes ?? 0
    t.odometerMiles = Math.round((t.odometerMiles + (r.odometerMiles ?? 0)) * 10) / 10
    out.set(r.driverId, t)
  }
  return out
}

/** 125 -> "2:05" */
export function hoursText(minutes: number | null | undefined): string {
  if (minutes == null) return "—"
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`
}
