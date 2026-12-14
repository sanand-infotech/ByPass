import { z } from "zod"

// Validators ported from add_passengers.dart. One deliberate consistency
// fix vs. the original: Add used a full E.164 phone widget (IntlPhoneField)
// while Edit used a bare text field with only a length>=3 check — meaning a
// passenger's phone format could drift after an edit. Both forms use the
// same rule here.
export const passengerFormSchema = z.object({
  firstName: z.string().trim().min(1, "Invalid First Name"),
  lastName: z.string().trim().min(1, "Invalid Last Name"),
  email: z.string().trim().toLowerCase().email("Invalid Email").or(z.literal("")),
  mobile: z
    .string()
    .trim()
    .min(4, "Invalid Number")
    .max(20, "Invalid Number"),
  clientCode: z.string().trim(),
  comment: z.string().trim(),
  dob: z.string(), // yyyy-MM-dd
  street: z.string().trim().min(1, "Invalid Address"),
  city: z.string().trim().min(1, "Invalid Address"),
  state: z.string().trim().min(1, "Invalid Address"),
  zipcode: z.string().trim().min(1, "Invalid Address"),
})

export type PassengerFormValues = z.infer<typeof passengerFormSchema>

const today = new Date().toISOString().slice(0, 10)

export const PASSENGER_FORM_DEFAULTS: PassengerFormValues = {
  firstName: "",
  lastName: "",
  email: "",
  mobile: "",
  clientCode: "",
  comment: "",
  dob: today,
  street: "",
  city: "",
  state: "",
  zipcode: "",
}

/** Edit Passenger has no address fields at all in the original (address is
 * set once at creation and never editable through this UI) and no email
 * (disabled, uneditable). */
export const editPassengerFormSchema = passengerFormSchema
  .omit({ email: true, street: true, city: true, state: true, zipcode: true })
export type EditPassengerFormValues = z.infer<typeof editPassengerFormSchema>
