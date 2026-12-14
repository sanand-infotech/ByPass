"use client"

import { AlarmClock, CheckCircle2, Clock, Gauge, MessageSquareQuote, PenLine, Route as RouteIcon, Star, XCircle } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import type { Feedback, LegReport, TripReport } from "@/lib/trips/report"
import { cn } from "@/lib/utils"

function clock(iso: string | null, timeZone: string) {
  if (!iso) return null
  try {
    return new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone })
  } catch {
    return new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })
  }
}

function wall(t: string | null) {
  if (!t) return null
  const [h, m] = t.split(":").map(Number)
  if (!Number.isFinite(h) || !Number.isFinite(m)) return t
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`
}

function delayText(minutes: number | null, noun: string) {
  if (minutes === null) return null
  if (minutes === 0) return `right on ${noun}`
  const abs = Math.abs(minutes)
  const span = abs >= 60 ? `${Math.floor(abs / 60)} h ${abs % 60} min` : `${abs} min`
  return minutes > 0 ? `${span} after ${noun}` : `${span} before ${noun}`
}

const ARRIVAL = {
  on_time: { label: "On time", className: "bg-success/12 text-success", icon: CheckCircle2 },
  late: { label: "Late", className: "bg-destructive/12 text-destructive", icon: AlarmClock },
  early: { label: "Very early", className: "bg-warning/15 text-warning", icon: Clock },
} as const

function Stars({ rating }: { rating: number }) {
  return (
    <span className="inline-flex items-center gap-0.5" aria-label={`${rating} out of 5`}>
      {Array.from({ length: 5 }, (_, i) => {
        const fill = Math.max(0, Math.min(1, rating - i))
        return (
          <span key={i} className="relative inline-block size-3.5">
            <Star className="text-muted-foreground/40 absolute inset-0 size-3.5" aria-hidden />
            <span className="absolute inset-0 overflow-hidden" style={{ width: `${fill * 100}%` }}>
              <Star className="size-3.5 fill-amber-400 text-amber-400" aria-hidden />
            </span>
          </span>
        )
      })}
      <span className="text-muted-foreground ml-1 text-xs tabular-nums">{rating.toFixed(1)}</span>
    </span>
  )
}

function Row({ label, planned, actual, note, tone }: { label: string; planned: string | null; actual: string | null; note: string | null; tone?: "late" | "ok" }) {
  return (
    <div className="grid grid-cols-[6.5rem_1fr] items-baseline gap-2 text-sm">
      <span className="text-muted-foreground text-xs font-medium">{label}</span>
      <span className="min-w-0">
        <span className="font-medium tabular-nums">{actual ?? <span className="text-muted-foreground font-normal">Not recorded</span>}</span>
        {planned ? <span className="text-muted-foreground"> · planned {planned}</span> : null}
        {note ? (
          <span className={cn("block text-xs", tone === "late" ? "text-destructive" : "text-muted-foreground")}>{note}</span>
        ) : null}
      </span>
    </div>
  )
}

function LegCard({ title, leg, timeZone, isReturn }: { title: string | null; leg: LegReport; timeZone: string; isReturn: boolean }) {
  const arrival = leg.arrival ? ARRIVAL[leg.arrival] : null
  const pickupLate = leg.pickupDelayMinutes !== null && leg.pickupDelayMinutes > 5
  return (
    <div className="grid gap-3">
      {title || arrival ? (
        <div className="flex flex-wrap items-center gap-2">
          {title ? <p className="text-xs font-semibold">{title}</p> : null}
          {arrival ? (
            <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold", arrival.className)}>
              <arrival.icon className="size-3" aria-hidden /> {arrival.label}
            </span>
          ) : null}
          {leg.rideMinutes !== null ? <span className="text-muted-foreground text-xs">{leg.rideMinutes} min on board</span> : null}
        </div>
      ) : null}

      <div className="grid gap-2">
        <Row
          label={isReturn ? "Return pick-up" : "Picked up"}
          planned={wall(leg.scheduledPickup)}
          actual={clock(leg.pickedUpAt, timeZone)}
          note={delayText(leg.pickupDelayMinutes, "the scheduled time")}
          tone={pickupLate ? "late" : "ok"}
        />
        <Row
          label={isReturn ? "Dropped home" : "Dropped off"}
          planned={isReturn ? null : wall(leg.appointment) ? `appt ${wall(leg.appointment)}` : null}
          actual={clock(leg.droppedOffAt, timeZone)}
          note={isReturn ? null : delayText(leg.arrivalDelayMinutes, "the appointment")}
          tone={leg.arrival === "late" ? "late" : "ok"}
        />
      </div>

      {leg.milesCovered !== null || leg.routeMiles !== null || leg.billedMiles !== null ? (
        <div className="grid grid-cols-3 gap-2">
          {[
            { label: "Driven (GPS)", value: leg.milesCovered, icon: Gauge },
            { label: "Route", value: leg.routeMiles, icon: RouteIcon },
            { label: "Billed", value: leg.billedMiles, icon: CheckCircle2 },
          ].map((m) => (
            <div key={m.label} className="bg-card rounded-lg border px-2.5 py-2">
              <p className="text-muted-foreground flex items-center gap-1 text-[10px] font-semibold tracking-wide uppercase">
                <m.icon className="size-3" aria-hidden /> {m.label}
              </p>
              <p className="text-sm font-semibold tabular-nums">{m.value !== null ? `${m.value.toFixed(1)} mi` : "—"}</p>
            </div>
          ))}
        </div>
      ) : null}

      {leg.signature || leg.signedAt ? (
        <div className="bg-card flex items-center gap-3 rounded-lg border p-2.5">
          {leg.signature ? (
            // eslint-disable-next-line @next/next/no-img-element -- inline data URL, nothing to optimise
            <img src={leg.signature} alt="Passenger signature" className="h-14 w-32 rounded border bg-white object-contain dark:invert" />
          ) : (
            <span className="text-muted-foreground grid h-14 w-32 place-items-center rounded border text-[11px]">No image</span>
          )}
          <p className="text-muted-foreground flex items-center gap-1.5 text-xs">
            <PenLine className="size-3.5" aria-hidden />
            {leg.signedAt ? `Signed at ${clock(leg.signedAt, timeZone)}` : "Signed"}
          </p>
        </div>
      ) : null}
    </div>
  )
}

function FeedbackBlock({ who, feedback, timeZone }: { who: string; feedback: Feedback; timeZone: string }) {
  return (
    <div className="bg-card rounded-lg border p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-semibold">{who}</span>
        {feedback.rating !== null ? <Stars rating={feedback.rating} /> : null}
        {feedback.at ? <span className="text-muted-foreground ml-auto text-[11px]">{clock(feedback.at, timeZone)}</span> : null}
      </div>
      {feedback.text ? <p className="mt-1.5 text-sm">“{feedback.text}”</p> : null}
    </div>
  )
}

/**
 * The "how it went" part of trip details: actual times against the schedule, distance driven versus
 * billed, the passenger's signature and both sides' feedback. For cancelled trips, who cancelled and why.
 */
export function TripReportSection({ report, status, round }: { report: TripReport; status: string | null; round: boolean }) {
  const tz = report.timeZone
  if (status === "cancelled") {
    return (
      <div className="grid gap-2 text-sm">
        <p className="flex items-center gap-2 font-medium">
          <XCircle className="text-destructive size-4" aria-hidden />
          {report.cancelledByPassenger ? "Cancelled by the passenger" : "Cancelled"}
        </p>
        {report.cancellationReason ? (
          <p className="text-muted-foreground">
            Reason: <span className="text-foreground">{report.cancellationReason}</span>
          </p>
        ) : (
          <p className="text-muted-foreground text-xs">No reason was recorded. See the history below.</p>
        )}
      </div>
    )
  }

  return (
    <div className="grid gap-4">
      {!report.hasRunData ? (
        <p className="text-muted-foreground text-sm">
          The driver app recorded no times, distance or signature for this trip. It may have been completed from the portal.
        </p>
      ) : (
        <>
          <LegCard title={round ? "Leg 1 · To the appointment" : null} leg={report.outbound} timeZone={tz} isReturn={false} />
          {report.return ? (
            <div className="border-t pt-4">
              <LegCard title="Leg 2 · Return home" leg={report.return} timeZone={tz} isReturn />
            </div>
          ) : null}
        </>
      )}

      {report.passengerFeedback || report.driverFeedback ? (
        <div className="grid gap-2 border-t pt-4">
          <p className="text-muted-foreground flex items-center gap-1.5 text-xs font-semibold tracking-wide uppercase">
            <MessageSquareQuote className="size-3.5" aria-hidden /> Feedback
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            {report.passengerFeedback ? <FeedbackBlock who="Passenger" feedback={report.passengerFeedback} timeZone={tz} /> : null}
            {report.driverFeedback ? <FeedbackBlock who="Driver" feedback={report.driverFeedback} timeZone={tz} /> : null}
          </div>
        </div>
      ) : null}

      <p className="text-muted-foreground text-[11px]">
        Times in {tz.replace(/_/g, " ")}. On time means arriving no more than 5 min after the appointment.
      </p>
    </div>
  )
}

/** One line for the top of a finished trip: arrival and distance at a glance. */
export function TripReportSummary({ report }: { report: TripReport }) {
  if (!report.hasRunData) return null
  const o = report.outbound
  const arrival = o.arrival ? ARRIVAL[o.arrival] : null
  const miles = (o.milesCovered ?? 0) + (report.return?.milesCovered ?? 0)
  return (
    <div className="flex flex-wrap items-center gap-2">
      {arrival ? (
        <Badge variant="outline" className={cn("gap-1 border-transparent", arrival.className)}>
          <arrival.icon className="size-3" aria-hidden />
          {o.arrivalDelayMinutes !== null ? `${arrival.label} · ${delayText(o.arrivalDelayMinutes, "appt")}` : arrival.label}
        </Badge>
      ) : null}
      {miles > 0 ? (
        <Badge variant="outline" className="gap-1">
          <Gauge className="size-3" aria-hidden /> {miles.toFixed(1)} mi driven
        </Badge>
      ) : null}
      {o.signature || o.signedAt ? (
        <Badge variant="outline" className="gap-1">
          <PenLine className="size-3" aria-hidden /> Signed
        </Badge>
      ) : null}
      {report.passengerFeedback?.rating ? (
        <Badge variant="outline" className="gap-1">
          <Star className="size-3 fill-amber-400 text-amber-400" aria-hidden /> {report.passengerFeedback.rating.toFixed(1)}
        </Badge>
      ) : null}
    </div>
  )
}
