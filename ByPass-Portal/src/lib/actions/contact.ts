"use server"

import { cookies, headers } from "next/headers"

import { sendDemoRequest } from "@/lib/email/send-demo-request"
import { guardPublicForm, sentCookieName, sentCookieOptions } from "@/lib/security/form-guard"
import {
  demoRequestFieldErrors,
  demoRequestSchema,
  isLikelySpam,
  readDemoRequest,
  type DemoRequestField,
  type DemoRequestValues,
} from "@/lib/validations/contact"

export type DemoRequestState = {
  status: "idle" | "success" | "error"
  message?: string
  fieldErrors?: Partial<Record<DemoRequestField, string>>
  /** Echoed back so the form keeps what was typed after a failed submit. */
  values?: DemoRequestValues
  name?: string
  /** This email (or browser) already sent a request: the form shows that instead of asking again. */
  alreadySent?: boolean
}

/** Public "Book a demo" form. No sign-in; validated and emailed server-side. */
export async function submitDemoRequest(
  _prev: DemoRequestState,
  formData: FormData
): Promise<DemoRequestState> {
  const values = readDemoRequest((key) => formData.get(key))

  // Pretend it worked so bots get no signal, but send nothing.
  if (isLikelySpam(values)) {
    return { status: "success", name: values.name.trim() || undefined }
  }

  const parsed = demoRequestSchema.safeParse(values)
  if (!parsed.success) {
    return {
      status: "error",
      message: "Please check the highlighted fields.",
      fieldErrors: demoRequestFieldErrors(parsed.error),
      values,
    }
  }

  const cookieStore = await cookies()
  const guard = await guardPublicForm({
    form: "demo_request",
    email: parsed.data.email,
    headers: await headers(),
    cookies: cookieStore,
    startedAt: formData.get("started_at"),
  })
  if (!guard.ok) {
    if (guard.reason === "bot") return { status: "success", name: parsed.data.name }
    return { status: "error", message: guard.message, values, alreadySent: guard.reason === "duplicate" }
  }

  try {
    await sendDemoRequest(parsed.data)
  } catch (err) {
    console.error("Demo request failed:", err)
    await guard.cancel()
    return {
      status: "error",
      message: "We couldn't send your request just now. Please try again in a few minutes.",
      values,
    }
  }

  cookieStore.set(sentCookieName("demo_request"), "1", sentCookieOptions("demo_request"))
  return { status: "success", name: parsed.data.name }
}
