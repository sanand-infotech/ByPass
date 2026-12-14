// Pure helpers for the SMTP transport (no secrets, no I/O) so they can be
// unit-tested without a mail server.

export type SmtpConnection = {
  port: number
  /** true = implicit TLS (port 465); false = plain connect then STARTTLS. */
  secure: boolean
}

/**
 * Port 465 needs TLS from the first byte; 587/25/2525 use STARTTLS. Getting
 * this wrong doesn't fail cleanly — the client waits for a greeting that never
 * comes and the send times out. SMTP_SECURE=true|false overrides the guess.
 */
export function smtpConnection(env: {
  SMTP_PORT?: string
  SMTP_SECURE?: string
}): SmtpConnection {
  const parsed = Number(env.SMTP_PORT?.trim() || 587)
  const port = Number.isInteger(parsed) && parsed > 0 ? parsed : 587
  const override = env.SMTP_SECURE?.trim().toLowerCase()
  const secure =
    override === "true" || override === "1"
      ? true
      : override === "false" || override === "0"
        ? false
        : port === 465
  return { port, secure }
}

const EMAIL_RE = /[^\s<>"'@]+@[^\s<>"'@]+\.[^\s<>"'@]+/g

/**
 * One-line, log-safe description of a nodemailer failure: the error code,
 * the SMTP command and reply code, and the first part of the server's reply
 * with email addresses masked. Never includes the message body, so the
 * temporary password can't leak into logs.
 */
export function describeSmtpError(err: unknown): string {
  if (!(err instanceof Error)) return "unknown error"
  const e = err as Error & {
    code?: unknown
    command?: unknown
    responseCode?: unknown
    response?: unknown
  }
  const parts: string[] = []
  if (typeof e.code === "string" && e.code) parts.push(`code=${e.code}`)
  if (typeof e.command === "string" && e.command) parts.push(`command=${e.command}`)
  if (typeof e.responseCode === "number") parts.push(`reply=${e.responseCode}`)
  const detail =
    typeof e.response === "string" && e.response ? e.response : e.message
  if (detail) {
    const clean = detail.replace(EMAIL_RE, "<email>").replace(/\s+/g, " ").trim()
    parts.push(clean.length > 200 ? `${clean.slice(0, 200)}…` : clean)
  }
  return parts.length ? parts.join(" ") : e.name
}

/** Plain-English hint for the dispatcher, based on the failure code. */
export function smtpFailureHint(err: unknown): string {
  const e = err as { code?: unknown; responseCode?: unknown } | null
  const code = typeof e?.code === "string" ? e.code : ""
  const reply = typeof e?.responseCode === "number" ? e.responseCode : 0
  if (code === "EAUTH" || reply === 535 || reply === 534)
    return "The mail server rejected the sign-in (check the SMTP username/app password)."
  if (code === "ETIMEDOUT" || code === "ESOCKET" || code === "ECONNECTION" || code === "ETIMEOUT")
    return "Couldn't reach the mail server (check the SMTP host and port)."
  if (code === "EENVELOPE" || reply === 550 || reply === 553 || reply === 554)
    return "The mail server refused the sender or recipient address."
  return "The mail server didn't accept the message."
}
