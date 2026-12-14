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
