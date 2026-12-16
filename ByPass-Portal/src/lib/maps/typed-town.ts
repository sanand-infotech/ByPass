// Matching Ola Maps results to the town somebody typed (Stadia's own version is in stadia-mappers.ts).
// Pure, with relative .ts imports only, so the unit tests load it directly.

import type { OlaGeocodeResult } from "../ola-maps/types.ts"
import { plain, type TypedAddress } from "./stadia-mappers.ts"

const words = (s: string) => ` ${plain(s).replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `

/**
 * Whether a result's address names the area or town typed after the street. The last part (usually
 * the state) only counts when it is the only one: a street elsewhere in the same state is a look-alike.
 */
export function addressInTypedTown(r: OlaGeocodeResult, typed: TypedAddress): boolean {
  const towns = typed.places.length > 1 ? typed.places.slice(0, -1) : typed.places
  const text = words([r.formattedAddress, r.city, r.county].join(" "))
  return towns.some((t) => text.includes(words(t)))
}

/** The town from a townQueries search, carrying the street as typed; null when none of them is the town. */
export function townFrom(results: OlaGeocodeResult[], typed: TypedAddress): OlaGeocodeResult | null {
  const places = typed.places.map(plain)
  const town = results.find((r) => places.includes(plain(r.name)) || places.includes(plain(r.city)))
  if (!town) return null
  const at = places.includes(plain(town.name)) ? places.indexOf(plain(town.name)) : places.indexOf(plain(town.city))
  return {
    ...town,
    street: [typed.street, ...typed.places.slice(0, at)].join(", "),
    city: town.city || town.name,
    zipcode: typed.zipcode || town.zipcode,
    approximate: true,
  }
}
