import { z } from "zod"

export const BLOOD_GROUPS = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"] as const
export const LICENSE_CLASSES = ["MGV", "LMV", "HMV", "HGMV", "HPMV/HTV", "Trailer"] as const

// Validators ported from add_driver.dart. Two deliberate fixes vs. the
// original, called out where they apply:
//  - organDonor is a real boolean here in both Add and Edit (Add's Flutter
//    form sent the raw string "Yes"/"No" into the boolean column in one
//    branch, inconsistent with Edit's correct conversion).
//  - bloodGroup submits null when unset in both Add and Edit (Edit's
//    Flutter form had no such fallback, risking the enum column rejecting
//    the placeholder string "Select Blood Group").
export const driverFormSchema = z.object({
  firstName: z.string().trim().min(1, "Invalid First name"),
  lastName: z.string().trim().min(1, "Invalid Last Name"),
  email: z.string().trim().toLowerCase().email("Invalid Email"),
  mobile: z.string().trim(),
  clientCode: z.string().trim(),
  comment: z.string().trim(),
  dob: z.string(), // yyyy-MM-dd
  pullOutTime: z.string(), // "HH:MM"
  pullInTime: z.string(),
  street: z.string().trim().min(1, "Invalid Address"),
  city: z.string().trim().min(1, "Invalid Address"),
  state: z.string().trim().min(1, "Invalid Address"),
  zipcode: z.string().trim().min(1, "Invalid Address"),
  bloodGroup: z.string(), // "" | one of BLOOD_GROUPS
  organDonor: z.boolean(),
  emergencyContactName: z.string().trim().min(3, "Invalid Contact Name"),
  emergencyContactNumber: z.string().trim().min(3, "Invalid Contact Number"),
  licenseNo: z.string().trim().min(3, "Invalid License No."),
  licenseIssueDate: z.string(),
  licenseClass: z.string(),
  licenseExpiryDate: z.string(),
})

export type DriverFormValues = z.infer<typeof driverFormSchema>

const today = new Date().toISOString().slice(0, 10)

export const DRIVER_FORM_DEFAULTS: DriverFormValues = {
  firstName: "",
  lastName: "",
  email: "",
  mobile: "",
  clientCode: "",
  comment: "",
  dob: today,
  pullOutTime: "04:00",
  pullInTime: "19:00",
  street: "",
  city: "",
  state: "",
  zipcode: "",
  bloodGroup: "",
  organDonor: false,
  emergencyContactName: "",
  emergencyContactNumber: "",
  licenseNo: "",
  licenseIssueDate: today,
  licenseClass: "LMV", // Default to LMV — matches add_driver_controller.dart's explicit choice.
  licenseExpiryDate: today,
}

/** Edit Driver form has no email field (disabled/uneditable in the
 * original) and no "created at" fields that only make sense once — this is
 * the subset Edit actually submits. */
export const editDriverFormSchema = driverFormSchema.omit({ email: true })
export type EditDriverFormValues = z.infer<typeof editDriverFormSchema>
