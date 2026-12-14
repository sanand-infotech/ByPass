import { z } from "zod"

/** Forgot password, step 1: the account's email. */
export const resetEmailSchema = z.object({
  email: z.string().trim().toLowerCase().email("Enter a valid email address."),
})

/** Step 2: the verification code from the email (Supabase sends 6 digits by default; projects can use up to 10). */
export const resetCodeSchema = z.object({
  code: z
    .string()
    .transform((v) => v.replace(/\s+/g, ""))
    .pipe(z.string().regex(/^\d{6,10}$/, "Enter the code from the email.")),
})

/** Step 3: the new password, with the 6–30 character rule the portal and mobile apps use. */
export const resetNewPasswordSchema = z
  .object({
    newPassword: z.string().min(6, "Use at least 6 characters").max(30, "Use 30 characters or fewer"),
    confirmPassword: z.string(),
  })
  .refine((v) => v.newPassword === v.confirmPassword, {
    path: ["confirmPassword"],
    message: "The passwords don't match",
  })

/** Supabase Auth's answer when a code is requested again too soon. */
export function isRateLimited(error: { status?: number; code?: string; message?: string }): boolean {
  return (
    error.status === 429 ||
    error.code === "over_email_send_rate_limit" ||
    /security purposes|rate limit/i.test(error.message ?? "")
  )
}

/** PostgREST / Postgres errors meaning the portal_email_exists function is not in this database yet. */
export function isMissingFunction(error: { code?: string; message?: string }): boolean {
  return error.code === "PGRST202" || error.code === "42883" || /could not find the function/i.test(error.message ?? "")
}
