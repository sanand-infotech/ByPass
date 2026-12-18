import type { Metadata } from "next"
import { Bike, CheckCircle2, Circle, MapPin, Package, XCircle } from "lucide-react"

import { TrackingMap } from "@/components/tracking/tracking-map"
import { mobilityAdmin } from "@/lib/mobility/quick-server"
import { cn } from "@/lib/utils"

import { AutoRefresh, DeliveryCode } from "./parcel-live"

export const metadata: Metadata = { title: "Your parcel", robots: { index: false, follow: false } }
// Always fresh: the page is about a delivery happening now.
export const dynamic = "force-dynamic"

type Parcel = {
  status: string
  pickup_name: string | null
  drop_name: string | null
  receiver_name: string | null
  size: string | null
  pilot: { name: string | null; vehicle: { type: string; make: string; model: string; colour: string; registration: string } | null } | null
  pilot_position: { lat: number; lng: number } | null
}

/** Milestones; `step` in [stage] is the last one reached. */
const STEPS = ["Booked", "Pilot assigned", "Picked up", "At your door", "Delivered"]

/** The last milestone in [STEPS] reached, and what to say about it. */
function stage(status: string, pilot: string | null): { step: number; headline: string; detail: string | null; over: boolean } {
  const who = pilot ?? "The pilot"
  switch (status) {
    case "searching":
      return { step: 0, headline: "Finding a pilot", detail: "The sender has booked a pilot for your parcel.", over: false }
    case "accepted":
      return { step: 1, headline: `${who} is collecting your parcel`, detail: null, over: false }
    case "arrived_pickup":
      return { step: 1, headline: `${who} is at the pickup`, detail: null, over: false }
    case "in_progress":
      return { step: 2, headline: "Your parcel is on its way", detail: `${who} is bringing it to you.`, over: false }
    case "arrived_drop":
      return { step: 3, headline: `${who} has arrived`, detail: "Meet the pilot and give them your delivery code.", over: false }
    case "completed":
      return { step: 4, headline: "Delivered", detail: "Your parcel has been handed over.", over: true }
    case "expired":
      return { step: 0, headline: "No pilot was found", detail: "The sender can book again.", over: true }
    default:
      return { step: 0, headline: "This delivery was cancelled", detail: "Please contact the sender.", over: true }
  }
}

/**
 * The page a parcel's receiver opens from the link the sender shares. No account needed: the 48-character token is
 * the access, and `track_parcel` returns only what this page shows (first names, no phone numbers). Links stop
 * working 24 hours after the delivery ends.
 */
export default async function ParcelTrackPage({ params }: PageProps<"/track/parcel/[token]">) {
  const { token } = await params
  const db = /^[0-9a-f]{48}$/.test(token) ? mobilityAdmin() : null
  const { data } = db ? await db.rpc("track_parcel", { p_token: token }) : { data: null }
  const p = (data as Parcel | null) ?? null

  if (!p) {
    return (
      <main className="bg-background flex min-h-svh items-center justify-center p-6">
        <div className="max-w-sm text-center">
          <h1 className="text-lg font-semibold">This link isn&apos;t active</h1>
          <p className="text-muted-foreground mt-1 text-sm">It may have expired after the delivery. Please ask the sender for an update.</p>
        </div>
      </main>
    )
  }

  const s = stage(p.status, p.pilot?.name ?? null)
  const cancelled = p.status === "cancelled" || p.status === "expired"
  const v = p.pilot?.vehicle
  const vehicle = v ? [[v.colour, v.make, v.model].filter(Boolean).join(" "), v.registration].filter(Boolean).join(" · ") : null

  return (
    <main className="bg-background min-h-svh">
      <AutoRefresh active={!s.over} />
      <div className="mx-auto grid max-w-lg gap-4 p-4 sm:p-6">
        <header>
          <p className="text-muted-foreground text-xs font-semibold tracking-wider uppercase">
            {p.receiver_name ? `Parcel for ${p.receiver_name}` : "Your parcel"}
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">{s.headline}</h1>
          {s.detail ? <p className="text-muted-foreground mt-1 text-sm">{s.detail}</p> : null}
        </header>

        {!s.over ? <DeliveryCode /> : null}

        {!cancelled ? (
          <ol className="bg-card grid gap-2.5 rounded-2xl border p-4" aria-label="Delivery progress">
            {STEPS.map((label, i) => {
              const done = i <= s.step
              const current = !s.over && i === s.step + 1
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
            <XCircle className="text-destructive size-5" aria-hidden /> {p.status === "expired" ? "No pilot found" : "Cancelled"}
          </div>
        )}

        {p.pilot_position ? (
          <div className="h-64 overflow-hidden rounded-2xl border">
            <TrackingMap lat={p.pilot_position.lat} lon={p.pilot_position.lng} />
          </div>
        ) : null}

        <section className="bg-card grid gap-3 rounded-2xl border p-4 text-sm">
          {p.pickup_name || p.drop_name ? (
            <p className="flex items-start gap-2.5">
              <MapPin className="text-muted-foreground mt-0.5 size-4 shrink-0" aria-hidden />
              <span>{[p.pickup_name, p.drop_name].filter(Boolean).join(" → ")}</span>
            </p>
          ) : null}
          {p.size ? (
            <p className="flex items-start gap-2.5">
              <Package className="text-muted-foreground mt-0.5 size-4 shrink-0" aria-hidden />
              <span className="capitalize">{p.size} parcel</span>
            </p>
          ) : null}
          <p className="flex items-start gap-2.5">
            <Bike className="text-muted-foreground mt-0.5 size-4 shrink-0" aria-hidden />
            <span>
              {p.pilot?.name ? `Pilot: ${p.pilot.name}` : "Pilot not assigned yet"}
              {vehicle ? <span className="text-muted-foreground block text-xs">{vehicle}</span> : null}
            </span>
          </p>
        </section>

        <p className="text-muted-foreground text-center text-xs">
          {s.over ? "Delivered with ByPass." : "This page updates every 15 seconds."}
        </p>
      </div>
    </main>
  )
}
