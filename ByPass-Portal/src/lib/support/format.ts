/**
 * How a support ticket reads in the portal. Mirrors the driver apps'
 * TicketDetailsFormat / category / status wording, from the office's side,
 * so both ends describe the same ticket the same way.
 */

export const CATEGORY_LABEL: Record<string, string> = {
  payment: "Payment",
  passenger: "Passenger report",
  trip: "Trip issue",
  vehicle: "Vehicle",
  documents: "Documents & profile",
  app: "App problem",
  other: "Something else",
}

export const PAYMENT_ISSUE_LABEL: Record<string, string> = {
  missing_payment: "A trip wasn't paid",
  wrong_amount: "Amount is wrong",
  payment_not_received: "Settled but not in my bank",
  settlement_delay: "Weekly settlement is late",
  early_settlement: "Question about an early settlement",
  other: "Other payment question",
}

export const PASSENGER_INCIDENT_LABEL: Record<string, string> = {
  no_show: "No-show",
  kept_waiting: "Kept me waiting",
  abusive_behaviour: "Abusive or rude behaviour",
  safety_concern: "Safety concern",
  vehicle_damage: "Damaged the vehicle",
  other: "Other",
}

/** Office-side meaning of each stored status (the driver app words it from the driver's side). */
export const OFFICE_STATUS: Record<string, { label: string; needsOffice: boolean }> = {
  open: { label: "Needs reply", needsOffice: true },
  replied: { label: "Driver replied", needsOffice: true },
  answered: { label: "Office replied", needsOffice: false },
  closed: { label: "Closed", needsOffice: false },
}

export function officeStatus(status: string) {
  return OFFICE_STATUS[status] ?? { label: status, needsOffice: false }
}

const money = (v: string) => (v.trim().startsWith("$") ? v.trim() : `$${v.trim()}`)

/** Driver app: vehicle change requests and mid-trip emergencies (details.request). */
export const REQUEST_LABEL: Record<string, string> = {
  account_deletion: "Delete my account",
  vehicle_change: "A different vehicle",
  trip_emergency: "Urgent help on a trip",
}

export const EMERGENCY_LABEL: Record<string, string> = {
  breakdown: "Vehicle broke down",
  flat_tyre: "Flat tyre",
  accident: "Accident",
  medical: "Passenger medical emergency",
  safety: "Driver doesn't feel safe",
  other: "Other emergency",
}

export const VEHICLE_CHANGE_REASON_LABEL: Record<string, string> = {
  breakdown: "Keeps breaking down or feels unsafe",
  needs_repair: "Needs a repair or service",
  damage: "Damaged",
  capacity: "Wrong size or no wheelchair access",
  other: "Something else",
}

/** True for a driver's mid-trip emergency, so the inbox can flag it. */
export function isUrgentTicket(details: unknown): boolean {
  return (
    !!details &&
    typeof details === "object" &&
    !Array.isArray(details) &&
    ((details as Record<string, unknown>).urgent === "true" ||
      (details as Record<string, unknown>).request === "trip_emergency")
  )
}

function text(details: Record<string, unknown>, key: string): string | null {
  const v = details[key]
  if (typeof v === "string" && v.trim()) return v.trim()
  if (typeof v === "number") return String(v)
  return null
}

/** Label/value rows for the "Details" block. `tripFallback` is used when the app sent no trip label. */
export function ticketDetailRows(
  details: unknown,
  tripId: number | null,
  tripFallback?: string | null,
  /** When given, the Trip and Passenger rows link to the trip and to the passenger's profile. */
  links?: { trips: boolean; passengers: boolean; passengerId: number | null }
): { label: string; value: string; href?: string }[] {
  const d =
    details && typeof details === "object" && !Array.isArray(details)
      ? (details as Record<string, unknown>)
      : {}
  const rows: { label: string; value: string; href?: string }[] = []
  const add = (label: string, value: string | null, href?: string | null) => {
    if (value) rows.push(href ? { label, value, href } : { label, value })
  }

  const request = text(d, "request")
  add("Request", request ? (REQUEST_LABEL[request] ?? request) : null)
  const emergency = text(d, "emergency")
  add("What happened", emergency ? (EMERGENCY_LABEL[emergency] ?? emergency) : null)
  const reason = text(d, "reason")
  add("Reason", reason ? (VEHICLE_CHANGE_REASON_LABEL[reason] ?? reason) : null)
  add("Current vehicle", text(d, "current_vehicle"))
  const onBoard = text(d, "passenger_on_board")
  add("Passenger on board", onBoard ? (onBoard === "true" ? "Yes" : "No") : null)
  const replacement = text(d, "needs_replacement_vehicle")
  add("Replacement vehicle", replacement ? (replacement === "true" ? "Needed" : "Not needed") : null)
  const location = text(d, "location")
  add("Driver location", location)
  const issue = text(d, "issue")
  add("Issue", issue ? (PAYMENT_ISSUE_LABEL[issue] ?? issue) : null)
  const incident = text(d, "incident")
  add("Incident", incident ? (PASSENGER_INCIDENT_LABEL[incident] ?? incident) : null)
  add(
    "Trip",
    text(d, "trip_label") ?? tripFallback ?? (tripId ? `#${tripId}` : null),
    links?.trips && tripId ? `/trips?range=all&trip=${tripId}` : null
  )
  const passengerId = links?.passengerId ?? null
  add(
    "Passenger",
    text(d, "passenger_name") ?? (passengerId ? `Passenger #${passengerId}` : null),
    links?.passengers && passengerId ? `/passengers/${passengerId}` : null
  )
  const expected = text(d, "expected_amount")
  add("Expected", expected ? money(expected) : null)
  const received = text(d, "received_amount")
  add("Received", received ? money(received) : null)
  add("Transaction ID", text(d, "payment_reference"))
  add("Period", text(d, "period"))
  return rows
}
