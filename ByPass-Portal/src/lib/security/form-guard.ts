import "server-only"

import { createHmac } from "node:crypto"
import type { SupabaseClient } from "@supabase/supabase-js"

import { isMissingTableError } from "@/lib/api/db-errors"
import { clientIpFrom } from "@/lib/security/ip"
import {
  FORM_POLICIES,
  TOO_MANY_MESSAGE,
  WINDOWS,
  decideSubmission,
  isTooFast,
  type PublicForm,
} from "@/lib/security/form-policy"
import { MemoryRateLimiter } from "@/lib/security/rate-limit"
import { createAdminClient } from "@/lib/supabase/admin"

/**
 * Abuse protection for the public forms that send email (Book a demo, Careers, password reset).
 *
 * Four layers, cheapest first:
 * 1. A cookie set after a successful submit: the same browser can't send the same form again.
 * 2. A time trap: forms submitted faster than a person can type are treated as bots.
 * 3. In-memory burst limits per IP and per email on this server instance (no network call).
 * 4. Durable limits in Supabase (`public_form_submissions`, service role only): one submission per email
 *    per form inside the duplicate window, and hourly/daily caps per IP across server instances.
 *    Emails and IPs are stored only as keyed hashes. If the table isn't there yet, layers 1–3 still apply.
 */

const TABLE = "public_form_submissions"
const RETENTION_DAYS = 120

const limiter = new MemoryRateLimiter()
let warnedMissingTable = false

export function sentCookieName(form: PublicForm) {
  return `ur_sent_${form}`
}

function hashKey(kind: "email" | "ip", value: string): string {
  const secret = process.env.FORM_GUARD_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || "urbroute-form-guard"
  return createHmac("sha256", secret).update(`${kind}:${value.trim().toLowerCase()}`).digest("hex")
}

type HeaderSource = { get(name: string): string | null }
type CookieSource = { get(name: string): { value: string } | undefined }

export type GuardInput = {
  form: PublicForm
  email: string
  headers: HeaderSource
  cookies?: CookieSource
  /** Hidden `started_at` field the form fills in when shown. Ignored for forms without a time trap. */
  startedAt?: unknown
}

export type GuardResult =
  | {
      ok: true
      /** Call when the email could not be sent, so the person can try again. */
      cancel: () => Promise<void>
    }
  | {
      ok: false
      /** `bot`: answer as if it worked and send nothing, so bots learn nothing. */
      reason: "duplicate" | "rate_limited" | "bot"
      message: string
    }

export async function guardPublicForm(input: GuardInput): Promise<GuardResult> {
  const { form, headers, cookies } = input
  const policy = FORM_POLICIES[form]
  const email = input.email.trim().toLowerCase()
  const ip = clientIpFrom((name) => headers.get(name))

  if (policy.duplicateWindowMs !== null && cookies?.get(sentCookieName(form))) {
    return { ok: false, reason: "duplicate", message: policy.duplicateMessage }
  }

  if (isTooFast(form, input.startedAt, Date.now())) {
    return { ok: false, reason: "bot", message: "" }
  }

  const burst = [{ limit: policy.burstPerMinute, windowMs: WINDOWS.MINUTE }]
  const ipBurst = ip ? limiter.hit(`${form}|ip|${ip}`, burst) : { ok: true as const }
  const emailBurst = limiter.hit(`${form}|email|${email}`, burst)
  if (!ipBurst.ok || !emailBurst.ok) {
    return { ok: false, reason: "rate_limited", message: TOO_MANY_MESSAGE }
  }

  const admin = createAdminClient() as unknown as SupabaseClient | null
  if (!admin) return { ok: true, cancel: async () => {} }

  const emailHash = hashKey("email", email)
  const ipHash = ip ? hashKey("ip", ip) : null

  // Insert first, then count only earlier rows: two simultaneous submits can't both pass.
  const { data: inserted, error: insertError } = await admin
    .from(TABLE)
    .insert({ form, email_hash: emailHash, ip_hash: ipHash })
    .select("id")
    .single()

  if (insertError || !inserted) {
    if (insertError && isMissingTableError(insertError)) {
      if (!warnedMissingTable) {
        console.warn(`${TABLE} is missing: public form limits fall back to per-instance memory only.`)
        warnedMissingTable = true
      }
    } else {
      console.error("Form guard insert failed", insertError?.message)
    }
    // Fail open on storage problems: the in-memory and cookie layers still apply.
    return { ok: true, cancel: async () => {} }
  }

  const myId = (inserted as { id: number }).id
  const now = Date.now()
  const since = (ms: number) => new Date(now - ms).toISOString()
  const emailWindow = policy.duplicateWindowMs ?? WINDOWS.HOUR

  const countEarlier = async (column: "email_hash" | "ip_hash", value: string, windowMs: number, sameForm: boolean) => {
    let query = admin
      .from(TABLE)
      .select("id", { count: "exact", head: true })
      .eq(column, value)
      .lt("id", myId)
      .gte("created_at", since(windowMs))
    if (sameForm) query = query.eq("form", form)
    const { count, error } = await query
    if (error) throw error
    return count ?? 0
  }

  const remove = async () => {
    await admin.from(TABLE).delete().eq("id", myId)
  }

  try {
    const [sameEmail, ipLastHour, ipLastDay] = await Promise.all([
      countEarlier("email_hash", emailHash, emailWindow, true),
      ipHash ? countEarlier("ip_hash", ipHash, WINDOWS.HOUR, false) : Promise.resolve(0),
      ipHash ? countEarlier("ip_hash", ipHash, WINDOWS.DAY, false) : Promise.resolve(0),
    ])
    const decision = decideSubmission(form, { sameEmail, ipLastHour, ipLastDay })
    if (!decision.ok) {
      await remove()
      return decision
    }
  } catch (err) {
    console.error("Form guard check failed", err instanceof Error ? err.message : err)
  }

  // Keep the table small: now and then, drop rows older than the longest window.
  if (Math.random() < 0.02) {
    void admin
      .from(TABLE)
      .delete()
      .lt("created_at", since(RETENTION_DAYS * WINDOWS.DAY))
      .then(({ error }) => error && console.error("Form guard cleanup failed", error.message))
  }

  return { ok: true, cancel: remove }
}

/** Cookie options for the "already sent" marker set after a successful submit. */
export function sentCookieOptions(form: PublicForm) {
  const windowMs = FORM_POLICIES[form].duplicateWindowMs ?? 0
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge: Math.floor(windowMs / 1000),
  }
}
