import "server-only"

import { getDriverNames } from "@/lib/data/driver-names"
import { createClient } from "@/lib/supabase/server"
import type {
  DriverDocumentsRow,
  DriverVehicleDetailsRow,
  ProfileChangeRequestsRow,
} from "@/lib/supabase/database.types"

/** vehicleName: the vehicle a vehicle document / paperwork belongs to (null for personal documents). */
export type DocumentItem = DriverDocumentsRow & { driverName: string; vehicleName: string | null }
export type VehiclePaperworkItem = DriverVehicleDetailsRow & { driverName: string; vehicleName: string | null }
export type ProfileRequestItem = ProfileChangeRequestsRow & { driverName: string }

export type VerificationQueue = {
  documents: DocumentItem[]
  vehicles: VehiclePaperworkItem[]
  profileRequests: ProfileRequestItem[]
  error?: string
}

const NEEDS_ACTION = ["submitted", "change_requested"]

/** Items awaiting the office come first, then newest first. */
function byPriority<T extends { review_status?: string; status?: string; updated_at?: string; created_at: string }>(
  a: T,
  b: T
) {
  const pa = NEEDS_ACTION.includes(a.review_status ?? "") || a.status === "pending" ? 0 : 1
  const pb = NEEDS_ACTION.includes(b.review_status ?? "") || b.status === "pending" ? 0 : 1
  if (pa !== pb) return pa - pb
  return (b.updated_at ?? b.created_at).localeCompare(a.updated_at ?? a.created_at)
}

export async function getVerificationQueue(orgId: number): Promise<VerificationQueue> {
  const supabase = await createClient()
  const [docs, vehicles, requests] = await Promise.all([
    supabase.from("driver_documents").select("*").eq("org_id", orgId).limit(500),
    supabase.from("driver_vehicle_details").select("*").eq("org_id", orgId).limit(500),
    supabase.from("profile_change_requests").select("*").eq("org_id", orgId).limit(500),
  ])

  const error = docs.error?.message ?? vehicles.error?.message ?? requests.error?.message
  const names = await getDriverNames(orgId, [
    ...(docs.data ?? []).map((d) => d.driver_id),
    ...(vehicles.data ?? []).map((d) => d.driver_id),
    ...(requests.data ?? []).map((d) => d.driver_id),
  ])
  const nameOf = (id: number) => names.get(id) ?? `Driver #${id}`
  const vehicleIds = [
    ...new Set([...(docs.data ?? []), ...(vehicles.data ?? [])].map((r) => r.vehicle_id).filter((v): v is number => v != null)),
  ]
  const vehicleNames = new Map<number, string>()
  if (vehicleIds.length) {
    const { data: vs } = await supabase.from("vehicles").select("id, name, license_plate").eq("org_id", orgId).in("id", vehicleIds)
    for (const v of vs ?? []) vehicleNames.set(v.id, [v.name, v.license_plate].filter(Boolean).join(" · ") || `Vehicle #${v.id}`)
  }
  const vehicleOf = (id: number | null | undefined) => (id == null ? null : (vehicleNames.get(id) ?? `Vehicle #${id}`))

  return {
    documents: (docs.data ?? [])
      .map((d) => ({ ...d, driverName: nameOf(d.driver_id), vehicleName: vehicleOf(d.vehicle_id) }))
      .sort(byPriority),
    vehicles: (vehicles.data ?? [])
      .map((d) => ({ ...d, driverName: nameOf(d.driver_id), vehicleName: vehicleOf(d.vehicle_id) }))
      .sort(byPriority),
    profileRequests: (requests.data ?? [])
      .map((d) => ({ ...d, driverName: nameOf(d.driver_id) }))
      .sort(byPriority),
    error,
  }
}
