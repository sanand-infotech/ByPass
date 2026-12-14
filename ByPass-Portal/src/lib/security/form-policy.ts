// Rules for the public forms that send email: one submission per person per form, and limits per IP.
// Import-free so node:test can load it.

export type PublicForm = "demo_request" | "career_application" | "password_reset"

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

export type FormPolicy = {
  /**
   * The same email can't submit this form again within this window ("you've already sent this").
   * null = no duplicate rule (password reset may legitimately be repeated).
   */
  duplicateWindowMs: number | null
  /** Max submissions per email in an hour (only used when there is no duplicate rule). */
  perEmailPerHour: number
  /** Per visitor IP, durable across server instances. */
  perIpPerHour: number
  perIpPerDay: number
  /** Per IP per server instance, for bursts. */
  burstPerMinute: number
  /** Real people take a few seconds to fill a form; faster than this is treated as a bot. 0 = off. */
  minFillMs: number
  /** Message shown when the same email already submitted. */
  duplicateMessage: string
}

export const FORM_POLICIES: Record<PublicForm, FormPolicy> = {
  demo_request: {
    duplicateWindowMs: 30 * DAY,
    perEmailPerHour: 1,
    perIpPerHour: 3,
    perIpPerDay: 10,
    burstPerMinute: 2,
    minFillMs: 3000,
    duplicateMessage:
      "We already have a demo request from this email address, and our team will be in touch. There's no need to send it again.",
  },
  career_application: {
    duplicateWindowMs: 90 * DAY,
    perEmailPerHour: 1,
    perIpPerHour: 3,
    perIpPerDay: 10,
    burstPerMinute: 2,
    minFillMs: 3000,
    duplicateMessage:
      "We already have an application from this email address. One application is enough. We'll review it and get back to you.",
  },
  password_reset: {
    duplicateWindowMs: null,
    perEmailPerHour: 5,
    perIpPerHour: 10,
    perIpPerDay: 30,
    burstPerMinute: 3,
    minFillMs: 0,
    duplicateMessage: "",
  },
}

export const TOO_MANY_MESSAGE = "Too many requests from your connection. Please try again later."

/** Milliseconds a browser keeps the "already sent" note for a form (mirrors the duplicate window). */
export function rememberSentMs(form: PublicForm): number {
  return FORM_POLICIES[form].duplicateWindowMs ?? 0
}

/** True when the form was submitted implausibly fast after it was shown (or the timestamp is missing/bogus). */
export function isTooFast(form: PublicForm, startedAt: unknown, now: number): boolean {
  const min = FORM_POLICIES[form].minFillMs
  if (min <= 0) return false
  const started = typeof startedAt === "string" ? Number(startedAt) : typeof startedAt === "number" ? startedAt : NaN
  if (!Number.isFinite(started) || started <= 0) return true
  const elapsed = now - started
  // A timestamp from the future (or days old) means it wasn't set by our page.
  if (elapsed < min || elapsed > 7 * DAY) return true
  return false
}

export type SubmissionCounts = {
  /** Earlier submissions by this email for this form within the duplicate window (or the last hour when no window). */
  sameEmail: number
  ipLastHour: number
  ipLastDay: number
}

export type GuardDecision = { ok: true } | { ok: false; reason: "duplicate" | "rate_limited"; message: string }

/** Decides from durable counts (which already exclude the submission being checked). */
export function decideSubmission(form: PublicForm, counts: SubmissionCounts): GuardDecision {
  const policy = FORM_POLICIES[form]
  if (policy.duplicateWindowMs !== null && counts.sameEmail > 0) {
    return { ok: false, reason: "duplicate", message: policy.duplicateMessage }
  }
  if (policy.duplicateWindowMs === null && counts.sameEmail >= policy.perEmailPerHour) {
    return { ok: false, reason: "rate_limited", message: TOO_MANY_MESSAGE }
  }
  if (counts.ipLastHour >= policy.perIpPerHour || counts.ipLastDay >= policy.perIpPerDay) {
    return { ok: false, reason: "rate_limited", message: TOO_MANY_MESSAGE }
  }
  return { ok: true }
}

export const WINDOWS = { MINUTE, HOUR, DAY } as const
