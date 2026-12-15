"use server"

import { revalidatePath } from "next/cache"
import { describeDbError } from "@/lib/api/db-errors"

import { requireCurrentUser } from "@/lib/auth/current-user"
import { canControlDrivers } from "@/lib/auth/permissions"
import { inviteUser } from "@/lib/actions/invite-user"
import { createDriverAccount } from "@/lib/actions/create-driver-account"
import { sendDriverWelcome } from "@/lib/email/send-driver-welcome"
import { describeSmtpError, smtpFailureHint } from "@/lib/email/smtp-config"
import { createAdminClient } from "@/lib/supabase/admin"
import {
  getDriverDetail,
  getPast10TripsForDriver,
  type DriverDetail,
  type DriverPastTrip,
} from "@/lib/data/drivers"
import { createClient } from "@/lib/supabase/server"
import type { BloodGroup } from "@/lib/supabase/database.types"
import {
  driverFormSchema,
  editDriverFormSchema,
  type DriverFormValues,
  type EditDriverFormValues,
} from "@/lib/validations/driver"

/** bloodGroup is validated against BLOOD_GROUPS by the <Select> options,
 * not by zod (kept as a plain string there since "" means "unset") — this
 * cast reflects that, not an unchecked assumption. */
function toBloodGroup(value: string): BloodGroup | null {
  return (value || null) as BloodGroup | null
}

/** Not a mutation — see the identical note on getTripDetailAction in
 * actions/trips.ts for why a read lives in this "actions" file. */
export async function getDriverDetailAction(
  driverId: number
): Promise<{ detail: DriverDetail; pastTrips: DriverPastTrip[] } | null> {
  const user = await requireCurrentUser()
  if (!user.orgId) return null
  const detail = await getDriverDetail(user.orgId, driverId)
  if (!detail) return null
  const pastTrips = await getPast10TripsForDriver(user.orgId, driverId)
  return { detail, pastTrips }
}

export type ActionResult = { ok: true } | { ok: false; error: string }
export type CreateDriverResult =
  | {
      ok: true
      email: string
      password: string
      /** The new driver's id, for "View driver" and highlighting in the list. */
      driverId: number | null
      driverName: string
      /** Welcome email with the sign-in details is being sent. */
      emailStatus: WelcomeEmailStatus
      /** The account will be made to pick a new password on first sign-in. */
      mustChangePassword: boolean
      /** Why either of the above didn't happen, for the admin to see. */
      notice: string | null
    }
  | { ok: false; error: string }

/** hh:mm -> a timestamptz string anchored to a fixed UTC date — see the
 * comment on timeToHHMM in lib/data/drivers.ts for why UTC specifically. */
function hhmmToTimestamp(hhmm: string): string {
  const [h, m] = hhmm.split(":").map(Number)
  return new Date(Date.UTC(2024, 0, 1, h || 0, m || 0)).toISOString()
}

export async function createDriver(values: DriverFormValues): Promise<CreateDriverResult> {
  const user = await requireCurrentUser()
  if (!canControlDrivers(user)) {
    return { ok: false, error: "You don't have permission to add drivers." }
  }
  const parsed = driverFormSchema.safeParse(values)
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid form." }
  }
  const v = parsed.data

  const userData = {
    org_id: user.orgId,
    name: `${v.firstName.trim()} ${v.lastName.trim()}`,
    mobile: v.mobile.trim(),
    email: v.email,
    user_type: "driver",
    address: { street: v.street, city: v.city, state: v.state, zipcode: v.zipcode },
  }
  const driverData = {
    org_id: user.orgId,
    emergency_contact_name: v.emergencyContactName.trim(),
    emergency_contact_number: v.emergencyContactNumber.trim(),
    dob: v.dob || null,
    license_expiry_date: v.licenseExpiryDate || null,
    license_issue_date: v.licenseIssueDate || null,
    license_class: v.licenseClass || null,
    license_no: v.licenseNo.trim(),
    organ_donor: v.organDonor,
    blood_group: toBloodGroup(v.bloodGroup),
    comment: v.comment.trim(),
    client_code: v.clientCode.trim(),
    // Operational seed fields — write-once at creation, matching the
    // Flutter app; nothing in either UI subsequently edits these.
    next_event: "",
    last_event: "",
    run: "0",
    underperformed: "0",
    trips: "0",
    me: "0",
    mte: "0",
    on: "0",
    pull_out_time: hhmmToTimestamp(v.pullOutTime),
    pull_in_time: hhmmToTimestamp(v.pullInTime),
  }
  const driverName = `${v.firstName.trim()} ${v.lastName.trim()}`

  let email: string
  let password: string
  let driverId: number | null = null
  let mustChangePassword = false

  const admin = createAdminClient()
  if (admin) {
    // Fast path: one server-side round trip, first-login flag set at creation.
    const created = await createDriverAccount(admin, { email: v.email, userData, driverData })
    if (!created.ok) return created
    email = created.email
    password = created.password
    driverId = created.driverId
    mustChangePassword = true
  } else {
    // Without the service key: the legacy Edge Function, no first-login flag.
    const result = await inviteUser({ userData, driversTable: driverData })
    if (!result.ok) return result
    if (!result.email || !result.pass) {
      return { ok: false, error: "Driver created, but no credentials were returned." }
    }
    email = result.email
    password = result.pass
  }

  const email_ = await sendWelcomeEmail({
    to: email,
    driverName,
    orgName: user.org?.name ?? null,
    temporaryPassword: password,
  })

  const notices: string[] = []
  if (!mustChangePassword) notices.push("First-login password change isn't enabled on this server.")
  if (email_.status === "not_configured")
    notices.push("Email isn't set up on this server, so share the details below with the driver.")
  if (email_.status === "failed")
    notices.push(`The welcome email couldn't be sent. ${email_.hint} Share the details below with the driver yourself.`)

  revalidatePath("/drivers")
  return {
    ok: true,
    email,
    password,
    driverId,
    driverName,
    emailStatus: email_.status,
    mustChangePassword,
    notice: notices.length ? notices.join(" ") : null,
  }
}

export type WelcomeEmailStatus = "sent" | "failed" | "not_configured"

const WELCOME_EMAIL_TIMEOUT_MS = 15_000

/**
 * Sends the welcome email and waits for the mail server's answer, so the
 * dialog only says "sent" when it really was. Previously this ran in after()
 * and failures were invisible (only "Error" reached the logs). Capped at
 * ~15s so a dead mail server can't stall adding a driver. Never logs the
 * message (it holds the temporary password) — only the SMTP failure reason.
 */
async function sendWelcomeEmail(
  w: Parameters<typeof sendDriverWelcome>[0]
): Promise<{ status: WelcomeEmailStatus; hint?: string }> {
  if (!process.env.SMTP_HOST || !process.env.SMTP_FROM_EMAIL) {
    console.warn("Driver welcome email skipped: SMTP_HOST or SMTP_FROM_EMAIL not set")
    return { status: "not_configured" }
  }
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    await Promise.race([
      sendDriverWelcome(w),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(Object.assign(new Error("Timed out waiting for the mail server"), { code: "ETIMEOUT" })),
          WELCOME_EMAIL_TIMEOUT_MS
        )
      }),
    ])
    return { status: "sent" }
  } catch (err) {
    console.error("Driver welcome email failed:", describeSmtpError(err))
    return { status: "failed", hint: smtpFailureHint(err) }
  } finally {
    clearTimeout(timer)
  }
}

export async function updateDriver(
  driverId: number,
  driverUuid: string,
  values: EditDriverFormValues
): Promise<ActionResult> {
  const user = await requireCurrentUser()
  if (!canControlDrivers(user)) {
    return { ok: false, error: "You don't have permission to edit drivers." }
  }
  const parsed = editDriverFormSchema.safeParse(values)
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid form." }
  }
  const v = parsed.data

  const supabase = await createClient()
  if (!user.orgId) return { ok: false, error: "Your account isn't linked to an organization." }
  // The users row is found through the driver in this org, never trusted from the client.
  const { data: owner } = await supabase.from("drivers").select("uuid").eq("id", driverId).eq("org_id", user.orgId).maybeSingle()
  if (!owner?.uuid || owner.uuid !== driverUuid) return { ok: false, error: "That driver isn't in your organization." }

  // Two separate updates, same as DriversController.updateDriverVehicles —
  // not an upsert, users and drivers are different tables.
  // drivers first, then users; a failed users update puts the drivers fields back.
  const { data: previous, error: readError } = await supabase.from("drivers").select("dob, client_code, comment, blood_group, organ_donor, emergency_contact_name, emergency_contact_number, license_no, license_class, license_issue_date, license_expiry_date, pull_out_time, pull_in_time").eq("id", driverId).eq("org_id", user.orgId).maybeSingle()
  if (readError || !previous) return { ok: false, error: "Couldn't load the driver. Try again." }
  const { error: driverError } = await supabase
    .from("drivers")
    .update({
      dob: v.dob || null,
      client_code: v.clientCode.trim(),
      comment: v.comment.trim(),
      blood_group: toBloodGroup(v.bloodGroup),
      organ_donor: v.organDonor,
      emergency_contact_name: v.emergencyContactName.trim(),
      emergency_contact_number: v.emergencyContactNumber.trim(),
      license_no: v.licenseNo.trim(),
      license_class: v.licenseClass || null,
      license_issue_date: v.licenseIssueDate || null,
      license_expiry_date: v.licenseExpiryDate || null,
      pull_out_time: hhmmToTimestamp(v.pullOutTime),
      pull_in_time: hhmmToTimestamp(v.pullInTime),
    })
    .eq("id", driverId)
    .eq("org_id", user.orgId as number)

  if (driverError) return { ok: false, error: describeDbError(driverError).message }
  const { error: userError } = await supabase
    .from("users")
    .update({
      name: `${v.firstName.trim()} ${v.lastName.trim()}`,
      mobile: v.mobile.trim(),
      address: { street: v.street, city: v.city, state: v.state, zipcode: v.zipcode },
    })
    .eq("uuid", owner.uuid)
    .eq("org_id", user.orgId)
  if (userError) {
    const { error: revertError } = await supabase.from("drivers").update(previous).eq("id", driverId).eq("org_id", user.orgId)
    if (revertError) console.error(`[drivers] reverting driver ${driverId} failed`, revertError)
    return { ok: false, error: describeDbError(userError).message }
  }

  revalidatePath("/drivers")
  return { ok: true }
}
