import "server-only"

import { createClient } from "@/lib/supabase/server"

/**
 * Calls the ByPass portal's platform API (/api/v1/platform/*) as the signed-in user.
 * The portal checks the API key, the session and platform_admins, and holds all the business
 * rules; this console only shows and submits. The API key never reaches the browser.
 */

export type PortalResult<T> = { ok: true; data: T } | { ok: false; status: number; code?: string; error: string }

export async function portal<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<PortalResult<T>> {
  // Read the session first: it makes every page that calls the portal per-request (never prerendered).
  const supabase = await createClient()
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) return { ok: false, status: 401, error: "Your session has ended. Sign in again." }

  const base = process.env.BYPASS_PORTAL_URL?.replace(/\/+$/, "")
  const key = process.env.BYPASS_PORTAL_API_KEY
  if (!base || !key) return { ok: false, status: 503, error: "The console is not configured (BYPASS_PORTAL_URL, BYPASS_PORTAL_API_KEY)." }

  try {
    const res = await fetch(`${base}/api/v1/platform${path}`, {
      method: init.method ?? "GET",
      headers: {
        "x-api-key": key,
        Authorization: `Bearer ${token}`,
        ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      cache: "no-store",
    })
    const json = (await res.json().catch(() => null)) as
      | { ok: true; data: T }
      | { ok: false; error?: { message?: string; code?: string } }
      | null
    if (res.ok && json && json.ok) return { ok: true, data: json.data }
    const err = json && !json.ok ? json.error : undefined
    return { ok: false, status: res.status, code: err?.code, error: err?.message ?? `The portal answered ${res.status}.` }
  } catch {
    return { ok: false, status: 502, error: "Could not reach the ByPass portal." }
  }
}

// ---- shapes returned by the platform API (see ByPass-Portal src/lib/platform/data.ts)

export type ServiceModel = "managed" | "portal_only"

export type PlatformOrg = {
  id: number
  name: string
  serviceModel: ServiceModel
  city: string | null
  timeZone: string | null
  createdAt: string
  owner: { name: string | null; email: string | null } | null
  counts: { drivers: number; passengers: number; tripsToday: number; tripsUpcoming: number }
}

export type TripStatus = "pending" | "started" | "pickedUp" | "dropping" | "droppedOff" | "completed" | "cancelled"

export type PlatformTrip = {
  id: number
  orgId: number
  orgName: string
  tripNumber: string | null
  date: string | null
  time: string | null
  status: TripStatus
  tripType: string | null
  pickup: string
  dropoff: string
  passenger: string | null
  driver: string | null
}

export type PlatformPerson = { id: number; name: string | null; mobile: string | null; isActive: boolean }

export type OrgStatus = "active" | "disabled" | "deleted"

export type PlatformOrgListItem = PlatformOrg & { status: OrgStatus; statusReason: string | null }

export type OrgDetail = {
  id: number
  name: string
  status: OrgStatus
  statusReason: string | null
  statusChangedAt: string | null
  deletedAt: string | null
  serviceModel: ServiceModel
  city: string | null
  timeZone: string | null
  createdAt: string
  ownerUuid: string | null
}

export type OrgUser = {
  uuid: string | null
  id: number
  name: string | null
  email: string | null
  mobile: string | null
  userType: "desktop" | "driver" | "passenger" | "admin" | null
  isActive: boolean
  isOwner: boolean
  /** Two-step sign-in on (portal staff only; null when unknown). */
  twoStep?: boolean | null
}

export type BillingPlan = {
  orgId: number
  configured: boolean
  currency: string
  monthlyFee: number
  perTripFee: number
  includedTrips: number
  taxPercent: number
  paymentTermsDays: number
  billingEmail: string | null
  gstin: string | null
  billingAddress: string | null
  notes: string | null
  updatedAt: string | null
}

export type AuditEntry = {
  id: number
  createdAt: string
  actorEmail: string | null
  orgId: number | null
  action: string
  details: Record<string, unknown>
}

export type InvoiceStatus = "issued" | "paid" | "void"

export type InvoiceAmounts = {
  tripCount: number
  includedTrips: number
  billableTrips: number
  monthlyFee: number
  perTripFee: number
  tripAmount: number
  subtotal: number
  taxPercent: number
  taxAmount: number
  total: number
}

export type BillingPreview = {
  month: string
  start: string
  end: string
  rows: {
    orgId: number
    orgName: string
    orgStatus: OrgStatus
    planConfigured: boolean
    amounts: InvoiceAmounts
    existingInvoice: { id: number; number: string; status: InvoiceStatus; total: number } | null
  }[]
}

export type Invoice = InvoiceAmounts & {
  id: number
  number: string
  orgId: number
  orgName: string
  periodStart: string
  periodEnd: string
  currency: string
  status: InvoiceStatus
  issuedAt: string
  dueDate: string | null
  paidAt: string | null
  paymentReference: string | null
  notes: string | null
  billTo: { name?: string | null; city?: string | null; email?: string | null; gstin?: string | null; address?: string | null }
}

export type TicketKind = "driver" | "org"
export type TicketStatus = "open" | "answered" | "replied" | "closed"

export type TicketSummary = {
  kind: TicketKind
  id: number
  orgId: number
  orgName: string
  subject: string
  category: string
  status: TicketStatus
  from: string | null
  createdAt: string
  lastMessageAt: string
}

export type TicketDetail = TicketSummary & {
  description: string | null
  tripNumber: string | null
  closedAt: string | null
  resolutionNote: string | null
  messages: { id: number; author: "driver" | "office" | "org" | "platform"; authorName: string | null; body: string; createdAt: string }[]
}

// ---- pilots, passengers and fares (ByPass-Portal src/lib/platform/mobility.ts)

export type Verification = "draft" | "submitted" | "approved" | "rejected"
export type DocumentKind = "driving_licence" | "photo" | "vehicle_rc" | "insurance"
export type MobilityRoleState = { role: "pilot" | "passenger"; status: "pending" | "active" | "suspended"; suspendedReason: string | null }
export type MobilityHistory = { id: number; at: string; action: string; actorKind: string; detail: Record<string, unknown> }

export type PilotListItem = {
  id: string
  name: string
  mobile: string
  email: string | null
  city: string | null
  verification: Verification
  accountStatus: string
  vehicle: { type: string; registration: string; make: string; model: string } | null
  updatedAt: string
  reviewedAt: string | null
}

export type PilotDocument = {
  id: number
  kind: DocumentKind
  vehicleId: number | null
  status: "pending" | "approved" | "rejected"
  reviewNote: string | null
  expiresOn: string | null
  uploadedAt: string
  reviewedAt: string | null
  fileType: "image" | "pdf"
  url: string | null
}

export type PilotDetail = PilotListItem & {
  rejectionReason: string | null
  licenceNumber: string | null
  licenceExpiry: string | null
  emergencyName: string | null
  emergencyPhone: string | null
  joinedAt: string
  roles: MobilityRoleState[]
  vehicleDetail: {
    id: number
    type: string
    make: string
    model: string
    colour: string
    registration: string
    seats: number
    parcelCapable: boolean
    status: string
  } | null
  documents: PilotDocument[]
  approvalBlocker: string | null
  history: MobilityHistory[]
}

export type MobilityAccount = {
  id: string
  name: string
  email: string | null
  mobile: string
  city: string | null
  status: "active" | "suspended" | "deleted"
  suspendedReason: string | null
  createdAt: string
  roles: MobilityRoleState[]
  pilotVerification: Verification | null
}

export type FareService = "ride" | "parcel" | "shared"
export type VehicleType = "bike" | "auto" | "car"

export type FareRule = {
  id: number
  createdAt: string
  cityId: number
  vehicleType: VehicleType
  service: FareService
  basePaise: number
  perKmPaise: number
  perMinPaise: number
  minimumPaise: number
  freeWaitMin: number
  waitPerMinPaise: number
  parcelMediumPaise: number
  parcelLargePaise: number
  parcelMaxKg: number | null
  sharedMaxPerKmPaise: number | null
  commissionPct: number
}

export type MobilityCity = { id: number; name: string; state: string | null; active: boolean }

export type PaymentStatus = "due" | "collected" | "disputed" | "refunded" | "waived"

/** A quick-ride, parcel or shared-ride payment, as /platform/mobility/payments returns it. */
export type MobilityPayment = {
  id: number
  receiptNo: string
  kind: "ride" | "parcel" | "shared"
  requestId: number | null
  bookingId: number | null
  amountPaise: number
  commissionPaise: number
  method: string
  status: PaymentStatus
  note: string | null
  createdAt: string
  collectedAt: string | null
  payer: { id: string; name: string; mobile: string | null }
  pilot: { id: string; name: string; mobile: string | null }
  from: string | null
  to: string | null
  /** What can be recorded next. */
  next: PaymentStatus[]
}
