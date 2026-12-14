// What a passenger's tracking page shows for a trip's state. Pure: unit tested.

export type TrackingRow = {
  trip_status: string | null
  trip_type: string | null
  appt_completed: boolean | null
  driver_first_name: string | null
  pickup_time: string | null
  return_pickup_time: string | null
}

export const TRACKING_STEPS = ["Booked", "Driver assigned", "On the way", "Picked up", "Arrived"] as const

export type TrackingStage = {
  /** Index into TRACKING_STEPS that is current; -1 when cancelled. */
  step: number
  headline: string
  detail: string | null
  cancelled: boolean
  /** Which leg the page is about: the return once the outbound is done. */
  leg: "outbound" | "return"
}

function time12(t: string | null): string | null {
  const m = /^(\d{1,2}):(\d{2})/.exec(t ?? "")
  if (!m) return null
  const h = Number(m[1])
  return `${h % 12 === 0 ? 12 : h % 12}:${m[2]} ${h >= 12 ? "PM" : "AM"}`
}

export function trackingStage(r: TrackingRow): TrackingStage {
  const status = r.trip_status ?? "pending"
  const returning = r.trip_type === "round" && !!r.appt_completed && status !== "completed"
  const leg = returning ? "return" : "outbound"
  const pickup = time12(returning ? r.return_pickup_time : r.pickup_time)
  const driver = r.driver_first_name || null

  if (status === "cancelled") return { step: -1, headline: "This ride was cancelled", detail: "Please call us if you need to rebook.", cancelled: true, leg }
  if (status === "completed") return { step: 4, headline: "You've arrived", detail: "Thanks for riding with us.", cancelled: false, leg }
  if (status === "droppedOff") return { step: 4, headline: returning ? "You're home" : "You've arrived", detail: null, cancelled: false, leg }
  if (status === "pickedUp" || status === "dropping") {
    return { step: 3, headline: returning ? "On the way home" : "On the way to your appointment", detail: driver ? `${driver} is driving.` : null, cancelled: false, leg }
  }
  if (status === "started") {
    return { step: 2, headline: `${driver ?? "Your driver"} is on the way`, detail: pickup ? `Pickup planned for ${pickup}.` : null, cancelled: false, leg }
  }
  if (!pickup) {
    return {
      step: driver ? 1 : 0,
      headline: returning ? "Call us when you're ready to go home" : "Waiting for your call",
      detail: "We'll set a pickup time when you call.",
      cancelled: false,
      leg,
    }
  }
  if (driver) return { step: 1, headline: `${driver} will pick you up at ${pickup}`, detail: null, cancelled: false, leg }
  return { step: 0, headline: `Pickup at ${pickup}`, detail: "A driver will be assigned before your ride.", cancelled: false, leg }
}

/** "lat,lon" → coordinates, or null for missing / zero / out-of-range values. */
export function parseLocation(raw: string | null | undefined): { lat: number; lon: number } | null {
  const [a, b] = (raw ?? "").split(",").map((x) => Number(x.trim()))
  if (!Number.isFinite(a) || !Number.isFinite(b) || (a === 0 && b === 0) || Math.abs(a) > 90 || Math.abs(b) > 180) return null
  return { lat: a, lon: b }
}
