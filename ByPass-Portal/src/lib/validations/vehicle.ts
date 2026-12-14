import { z } from "zod"

export const VEHICLE_CAPACITY_TYPES = ["1", "2", "3", "4", "5"] as const
export const VEHICLE_MAS_TYPES = ["SDN", "SUV"] as const

// Validators ported from add_vehicle.dart / edit_vehicle.dart (same rules in
// both — Edit reuses Add's validators verbatim per the Flutter source).
export const vehicleFormSchema = z.object({
  name: z.string().trim().min(3, "Invalid vehicle name"),
  make: z.string().trim().min(3, "Invalid vehicle make"),
  model: z.string().trim().min(3, "Invalid vehicle model"),
  color: z.string().trim().min(3, "Invalid vehicle color"),
  year: z
    .string()
    .trim()
    .refine((v) => v === "" || !Number.isNaN(Number(v)), "Invalid vehicle year"),
  smartphoneLogin: z.string().trim(),
  vehicleGroup: z.string().trim(),
  capacityType: z.string(),
  vin: z.string().trim(),
  others: z.string().trim(),
  licensePlate: z.string().trim().min(3, "Invalid License Plate"),
  expiration: z.string(), // yyyy-MM-dd
  masVehicleType: z.string(),
  comment: z.string().trim(),
  logisticCare: z.string().trim(),
  driverId: z.string(), // "" or a numeric id, from a <select>
  // Not in the Flutter form at all (both Add and Edit hardcode in_active:
  // false, a real bug — Edit silently reactivates every vehicle it saves).
  // This port exposes it as a real, honest toggle instead.
  inActive: z.boolean(),
})

export type VehicleFormValues = z.infer<typeof vehicleFormSchema>

export const VEHICLE_FORM_DEFAULTS: VehicleFormValues = {
  name: "",
  make: "",
  model: "",
  color: "",
  year: "",
  smartphoneLogin: "",
  vehicleGroup: "",
  capacityType: "",
  vin: "",
  others: "",
  licensePlate: "",
  expiration: new Date().toISOString().slice(0, 10),
  masVehicleType: "",
  comment: "",
  logisticCare: "",
  driverId: "",
  inActive: false,
}
