"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"

import { requireCurrentUser } from "@/lib/auth/current-user"
import { canControlDispatch, canEdit } from "@/lib/auth/permissions"
import { cleanCategories, PUSH_CATEGORY_KEYS } from "@/lib/notifications/push-categories"
import { loadOrgPushSettings, PushSettingsUnavailable, saveOrgPushSettings } from "@/lib/notifications/push-settings"
import { notificationsConfigured, sendTripNotification } from "@/lib/services/notifications"
import { notifyDriver } from "@/lib/services/trip-notify"
import { createClient } from "@/lib/supabase/server"

export type PushActionResult = { ok: true; message?: string } | { ok: false; error: string }

const categoryList = z.array(z.enum(PUSH_CATEGORY_KEYS as [string, ...string[]])).max(PUSH_CATEGORY_KEYS.length)

/** Saves which push categories the organization sends and which ones users may not mute. Admin only. */
export async function savePushSettingsAction(input: { disabled: string[]; locked: string[] }): Promise<PushActionResult> {
  const user = await requireCurrentUser()
  if (!user.orgId) return { ok: false, error: "Your account isn't linked to an organization." }
  if (!canEdit(user, "rules")) return { ok: false, error: "Only admins can change notification settings." }
  const parsed = z.object({ disabled: categoryList, locked: categoryList }).safeParse(input)
  if (!parsed.success) return { ok: false, error: "Invalid notification settings." }

  try {
    await saveOrgPushSettings(
      user.orgId,
      { disabled: cleanCategories(parsed.data.disabled), locked: cleanCategories(parsed.data.locked) },
      user.id
    )
  } catch (err) {
    return { ok: false, error: err instanceof PushSettingsUnavailable ? err.message : "Could not save notification settings." }
  }
  revalidatePath("/notifications")
  return { ok: true }
}

const messageSchema = z
  .object({
    target: z.enum(["all_drivers", "driver"]),
    driverId: z.number().int().positive().optional(),
    title: z.string().trim().min(1, "Add a title.").max(80, "Keep the title under 80 characters."),
    message: z.string().trim().min(1, "Write a message.").max(500, "Keep the message under 500 characters."),
  })
  .refine((v) => v.target !== "driver" || v.driverId !== undefined, { message: "Choose a driver.", path: ["driverId"] })

/** Sends an office message (category "messages") to one driver or every active driver. Dispatch only. */
export async function sendOfficeMessageAction(input: {
  target: "all_drivers" | "driver"
  driverId?: number
  title: string
  message: string
}): Promise<PushActionResult> {
  const user = await requireCurrentUser()
  if (!user.orgId) return { ok: false, error: "Your account isn't linked to an organization." }
  if (!canControlDispatch(user)) return { ok: false, error: "You need dispatch access to message drivers." }
  const parsed = messageSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the message." }
  if (!notificationsConfigured()) return { ok: false, error: "Push notifications aren't set up on the server yet." }
  const v = parsed.data
  if ((await loadOrgPushSettings(user.orgId)).disabled.includes("messages")) {
    return { ok: false, error: "Messages from the office are turned off in the push settings." }
  }

  if (v.target === "driver") {
    const supabase = await createClient()
    const { data: driver } = await supabase.from("drivers").select("id").eq("id", v.driverId!).eq("org_id", user.orgId).maybeSingle()
    if (!driver) return { ok: false, error: "That driver isn't in your organization." }
    const sent = await notifyDriver(supabase, user.orgId, driver.id, { category: "messages", title: v.title, message: v.message })
    return sent ? { ok: true, message: "Message sent." } : { ok: false, error: "The message couldn't be sent. Check the server logs." }
  }

  const result = await sendTripNotification({
    userId: 0,
    userType: "driver",
    orgId: user.orgId,
    tripId: 0,
    title: v.title,
    message: v.message,
    category: "messages",
  })
  if (!result.ok) return { ok: false, error: "The message couldn't be sent. Check the server logs." }
  return {
    ok: true,
    message: result.pushed !== undefined ? `Sent to ${result.pushed} phone${result.pushed === 1 ? "" : "s"} and saved in every driver's inbox.` : "Message sent.",
  }
}
