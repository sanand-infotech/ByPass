// Funding sources most ByPass organisations use, offered as one-click adds in the trip form.
// Pure (no imports), so the unit tests load it directly.

export type StandardSourceKey = "company" | "private_pay"

export type StandardSource = {
  key: StandardSourceKey
  name: string
  requiresAuthorization: boolean
  comment: string
}

export const STANDARD_FUNDING_SOURCES: StandardSource[] = [
  {
    key: "company",
    name: "Company Paid",
    requiresAuthorization: false,
    comment: "Billed to the organisation, for example employee transport.",
  },
  {
    key: "private_pay",
    name: "Private Pay",
    requiresAuthorization: false,
    comment: "Paid by the rider.",
  },
]

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "")

/** True when one of the org's source names already is this standard source ("Company-paid", "private-pay"). */
export function hasStandardSource(names: Array<string | null | undefined>, key: StandardSourceKey): boolean {
  const target = squash(STANDARD_FUNDING_SOURCES.find((s) => s.key === key)?.name ?? "")
  return names.some((n) => {
    const s = squash(n ?? "")
    return s === target || s.includes(target)
  })
}

/** The standard sources the org doesn't have yet, in display order. */
export function missingStandardSources(names: Array<string | null | undefined>): StandardSource[] {
  return STANDARD_FUNDING_SOURCES.filter((s) => !hasStandardSource(names, s.key))
}
