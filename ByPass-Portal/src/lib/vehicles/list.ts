import { expiryState, type ExpiryState } from "./history.ts"

export type VehicleFilter = "all" | "assigned" | "unassigned" | "expiring" | "inactive"

export const VEHICLE_FILTERS: { value: VehicleFilter; label: string }[] = [
  { value: "all", label: "Active fleet" },
  { value: "assigned", label: "Assigned" },
  { value: "unassigned", label: "No driver" },
  { value: "expiring", label: "Registration due" },
  { value: "inactive", label: "Inactive" },
]

export function parseVehicleFilter(v: string | string[] | undefined): VehicleFilter {
  const s = Array.isArray(v) ? v[0] : v
  return VEHICLE_FILTERS.some((f) => f.value === s) ? (s as VehicleFilter) : "all"
}

type VehicleLike = {
  name: string | null
  licensePlate: string | null
  vin: string | null
  make: string | null
  model: string | null
  driverName: string | null
  driverId: number | null
  inActive: boolean
  expiration: string | null
}

/** Registration is due when it has expired or expires within 30 days. */
export function registrationState(v: Pick<VehicleLike, "expiration">, now: Date = new Date()): ExpiryState | null {
  return expiryState(v.expiration, now)
}

function matches(v: VehicleLike, f: VehicleFilter, now: Date) {
  switch (f) {
    case "all":
      return !v.inActive
    case "assigned":
      return !v.inActive && v.driverId != null
    case "unassigned":
      return !v.inActive && v.driverId == null
    case "expiring": {
      const s = registrationState(v, now)?.state
      return !v.inActive && (s === "expired" || s === "expiring")
    }
    case "inactive":
      return v.inActive
  }
}

export function filterVehicles<T extends VehicleLike>(rows: T[], q: string, f: VehicleFilter, now: Date = new Date()): T[] {
  const needle = q.trim().toLowerCase()
  return rows.filter(
    (v) =>
      matches(v, f, now) &&
      (!needle ||
        [v.name, v.licensePlate, v.vin, v.make, v.model, v.driverName].some((x) => x?.toLowerCase().includes(needle)))
  )
}

export function countVehicles(rows: VehicleLike[], now: Date = new Date()): Record<VehicleFilter, number> {
  const out = { all: 0, assigned: 0, unassigned: 0, expiring: 0, inactive: 0 } as Record<VehicleFilter, number>
  for (const v of rows) for (const f of VEHICLE_FILTERS) if (matches(v, f.value, now)) out[f.value]++
  return out
}
