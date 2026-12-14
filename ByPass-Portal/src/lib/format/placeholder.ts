/** Ported from the Flutter app's checkEmptyAndTrim() helper, used across the
 * Passengers/Drivers/Vehicles list grids: blank/whitespace-only values show
 * as "NA" rather than an empty cell. */
export function checkEmptyAndTrim(value: string | null | undefined, placeholder = "NA"): string {
  const trimmed = (value ?? "").trim()
  return trimmed.length === 0 ? placeholder : trimmed
}
