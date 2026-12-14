import type { Metadata } from "next"
import { CalendarClock, Car, CheckCircle2, Circle, MapPin, XCircle } from "lucide-react"

import { TrackingMap } from "@/components/tracking/tracking-map"
import { createClient } from "@/lib/supabase/server"
import { parseLocation, TRACKING_STEPS, trackingStage, type TrackingRow } from "@/lib/tracking/stage"
import { cn } from "@/lib/utils"

export const metadata: Metadata = { title: "Your ride", robots: { index: false, follow: false } }
// Always fresh: the page is about a ride happening now.
export const dynamic = "force-dynamic"

type Row = TrackingRow & {
  org_name: string | null
  trip_number: string | null
  trip_date: string | null
  appointment_time: string | null
  pickup_city: string | null
  dropoff_city: string | null
  vehicle_name: string | null
  vehicle_plate: string | null
  driver_location: string | null
}

function longDate(d: string | null) {
  return d ? new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" }) : null
}

/**
 * "Where's my ride": the page a passenger opens from a tracking link. No
 * account needed; the token is the access, and the database returns only what
 * this page shows (no names beyond the driver's first name, no phone numbers).
 */
export default async function TrackPage({ params }: PageProps<"/track/[token]">) {
  const { token } = await params
  const supabase = await createClient()
  const valid = /^[A-Za-z0-9_-]{24,64}$/.test(token)
  const { data } = valid ? await supabase.rpc("trip_tracking" as never, { p_token: token } as never) : { data: null }
  const row = ((data as Row[] | null) ?? [])[0] ?? null

  if (!row) {
    return (
      <main className="bg-background flex min-h-svh items-center justify-center p-6">
        <div className="max-w-sm text-center">
          <h1 className="text-lg font-semibold">This link isn&apos;t active</h1>
          <p className="text-muted-foreground mt-1 text-sm">It may have expired after the ride. Please contact the transport company for an update.</p>
        </div>
      </main>
    )
  }

  const stage = trackingStage(row)
  const location = parseLocation(row.driver_location)
  const vehicle = [row.vehicle_name, row.vehicle_plate].filter(Boolean).join(" · ")

  return (
    <main className="bg-background min-h-svh">
      <div className="mx-auto grid max-w-lg gap-4 p-4 sm:p-6">
        <header>
          <p className="text-muted-foreground text-xs font-semibold tracking-wider uppercase">{row.org_name ?? "Your ride"}</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">{stage.headline}</h1>
          {stage.detail ? <p className="text-muted-foreground mt-1 text-sm">{stage.detail}</p> : null}
        </header>

        {!stage.cancelled ? (
          <ol className="bg-card grid gap-2.5 rounded-2xl border p-4" aria-label="Ride progress">
            {TRACKING_STEPS.map((label, i) => {
              const done = i < stage.step || (i === stage.step && i === TRACKING_STEPS.length - 1)
              const current = i === stage.step
              return (
                <li key={label} className="flex items-center gap-3 text-sm" aria-current={current ? "step" : undefined}>
                  {done ? (
                    <CheckCircle2 className="text-primary size-5" aria-hidden />
                  ) : (
                    <Circle className={cn("size-5", current ? "text-primary fill-primary/20" : "text-muted-foreground/40")} aria-hidden />
                  )}
                  <span className={cn(current ? "font-semibold" : done ? "" : "text-muted-foreground")}>{label}</span>
                </li>
              )
            })}
          </ol>
        ) : (
          <div className="bg-card flex items-center gap-3 rounded-2xl border p-4 text-sm">
            <XCircle className="text-destructive size-5" aria-hidden /> Cancelled
          </div>
        )}

        {location ? (
          <div className="h-64 overflow-hidden rounded-2xl border">
            <TrackingMap lat={location.lat} lon={location.lon} />
          </div>
        ) : null}

        <section className="bg-card grid gap-3 rounded-2xl border p-4 text-sm">
          <p className="flex items-start gap-2.5">
            <CalendarClock className="text-muted-foreground mt-0.5 size-4 shrink-0" aria-hidden />
            <span>
              {longDate(row.trip_date) ?? "Date to be confirmed"}
              {row.trip_number ? <span className="text-muted-foreground block text-xs">Trip {row.trip_number}</span> : null}
            </span>
          </p>
          {row.pickup_city || row.dropoff_city ? (
            <p className="flex items-start gap-2.5">
              <MapPin className="text-muted-foreground mt-0.5 size-4 shrink-0" aria-hidden />
              <span>
                {stage.leg === "return" ? [row.dropoff_city, row.pickup_city].filter(Boolean).join(" → ") : [row.pickup_city, row.dropoff_city].filter(Boolean).join(" → ")}
              </span>
            </p>
          ) : null}
          {row.driver_first_name || vehicle ? (
            <p className="flex items-start gap-2.5">
              <Car className="text-muted-foreground mt-0.5 size-4 shrink-0" aria-hidden />
              <span>
                {row.driver_first_name ? `Driver: ${row.driver_first_name}` : "Driver not assigned yet"}
                {vehicle ? <span className="text-muted-foreground block text-xs">{vehicle}</span> : null}
              </span>
            </p>
          ) : null}
        </section>

        <p className="text-muted-foreground text-center text-xs">This page updates when you refresh it.</p>
      </div>
    </main>
  )
}
