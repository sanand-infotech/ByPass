// Reading columns that only exist once a migration has been applied (e.g.
// pull_in_out_history.address, .vehicle_id). Production can lag behind the
// migrations, so a missing optional column must not fail the whole read.
// Import-free so the unit tests can load it directly.

export type DbError = { code?: string; message?: string }

/** The column PostgREST / Postgres says doesn't exist, or null for any other error. */
export function missingColumn(error: DbError | null): string | null {
  if (!error) return null
  const msg = error.message ?? ""
  // Postgres 42703: 'column pull_in_out_history.address does not exist'
  // PostgREST PGRST204: "Could not find the 'address' column of 'pull_in_out_history' in the schema cache"
  const pg = msg.match(/column\s+"?(?:[\w]+\.)?"?([\w]+)"?\s+does not exist/i)
  if (pg) return pg[1]
  const rest = msg.match(/could not find the '([\w]+)' column/i)
  if (rest) return rest[1]
  return null
}

/**
 * Runs `run` with the required plus optional columns. When the database
 * reports one of the optional columns missing, that column is dropped and the
 * read retried, so callers get every column that does exist. `missing` lists
 * what was dropped; rows simply lack those keys.
 */
export async function selectWithOptionalColumns<Row>(
  run: (columns: string) => PromiseLike<{ data: unknown; error: DbError | null }>,
  required: string[],
  optional: string[]
): Promise<{ data: Row[] | null; error: DbError | null; missing: string[] }> {
  let remaining = [...optional]
  const missing: string[] = []
  for (;;) {
    const { data, error } = await run([...required, ...remaining].join(", "))
    const column = missingColumn(error)
    if (column && remaining.includes(column)) {
      remaining = remaining.filter((c) => c !== column)
      missing.push(column)
      continue
    }
    return { data: (data as Row[] | null) ?? null, error, missing }
  }
}
