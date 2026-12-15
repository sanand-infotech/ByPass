type PgError = {
  code?: string | null
  message?: string | null
  details?: string | null
} | null

export function isMissingTableError(err: PgError): boolean {
  if (!err) return false
  if (err.code === "42P01" || err.code === "PGRST205") return true
  const msg = `${err.message ?? ""} ${err.details ?? ""}`.toLowerCase()
  return msg.includes("does not exist") || msg.includes("could not find the table")
}

export function isUniqueViolationError(err: PgError): boolean {
  return err?.code === "23505"
}

export type ClientDbError = { status: number; code: string; message: string }

/**
 * What an API client may see about a failed database or storage call. Postgres and PostgREST messages
 * name tables, columns, constraints and policies, so they are replaced with plain text by error class.
 * Messages the database raises on purpose for people to read (guard triggers: `raise exception ...` with
 * SQLSTATE P0001, or 42501 from our guards) are kept. `fallbackStatus` is used for anything unclassified.
 * Pure, so it is unit tested.
 */
export function describeDbError(err: PgError | undefined, fallbackStatus = 500, fallbackCode = "db_error"): ClientDbError {
  const code = err?.code ?? ""
  const raw = (err?.message ?? "").trim()
  if (code === "23505") return { status: 409, code: "conflict", message: "That record already exists." }
  if (code === "23503") return { status: 409, code: "invalid_reference", message: "A linked record doesn't exist, or this record is still in use." }
  if (["23502", "23514", "22P02", "22007", "22008", "22003", "22001", "22023"].includes(code)) {
    return { status: 400, code: "invalid_input", message: "Some of the values aren't valid." }
  }
  if (code === "PGRST116") return { status: 404, code: "not_found", message: "Not found." }
  if (isMissingTableError(err ?? null) || code === "42703" || code === "PGRST204") {
    return { status: 501, code: "not_enabled", message: "This feature isn't set up on the server yet." }
  }
  if (code === "42501") {
    // Row-level security refusals name the table; guard-trigger refusals are written for people.
    return /row-level security|permission denied for/i.test(raw) || !raw
      ? { status: 403, code: "forbidden", message: "You don't have permission to do that." }
      : { status: 403, code: "forbidden", message: raw }
  }
  if (code === "P0001" && raw) return { status: 400, code: "rejected", message: raw }
  return {
    status: fallbackStatus,
    code: fallbackCode,
    message: fallbackStatus >= 500 ? "Something went wrong on the server. Please try again." : "The request couldn't be completed.",
  }
}
