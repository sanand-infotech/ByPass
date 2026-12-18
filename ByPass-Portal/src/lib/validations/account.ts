import { z } from "zod"

const trimmed = (max: number) => z.string().trim().max(max, `Keep this under ${max} characters`)

/** What a signed-in dispatcher may change about themselves (RLS + guard_users_update enforce the rest). */
export const profileSchema = z.object({
  name: z.string().trim().min(2, "Enter your name").max(80, "Keep your name under 80 characters"),
  mobile: z
    .string()
    .trim()
    .max(24, "That phone number is too long")
    .refine((v) => v === "" || /^\+?[\d\s().-]{6,}$/.test(v), "Use digits, spaces, dashes or a leading +"),
  street: trimmed(120),
  city: trimmed(60),
  state: trimmed(40),
  zipcode: trimmed(12),
})

export type ProfileInput = z.infer<typeof profileSchema>

/**
 * Changing your own password: the current one is required, and the new one
 * keeps the 6–30 character rule the mobile and Flutter apps use.
 */
export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "Enter your current password"),
    newPassword: z
      .string()
      .min(6, "Use at least 6 characters")
      .max(30, "Use 30 characters or fewer"),
    confirmPassword: z.string(),
    /** Authenticator code; required by the action when two-step sign-in is on. */
    code: z.string().trim().max(12).optional(),
  })
  .refine((v) => v.newPassword === v.confirmPassword, {
    path: ["confirmPassword"],
    message: "The new passwords don't match",
  })
  .refine((v) => v.newPassword !== v.currentPassword, {
    path: ["newPassword"],
    message: "Choose a password that's different from your current one",
  })

export type ChangePasswordInput = z.infer<typeof changePasswordSchema>

/** users.address is stored as {street, city, state, zipcode}; an all-blank address is saved as null. */
export function toAddressJson(v: Pick<ProfileInput, "street" | "city" | "state" | "zipcode">) {
  const a = { street: v.street, city: v.city, state: v.state, zipcode: v.zipcode }
  return Object.values(a).some((x) => x.length > 0) ? a : null
}
