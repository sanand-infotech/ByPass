// Draft ANSI X12 837P (005010X222A1) claim file for non-emergency transport,
// built from a funding source's invoice lines. A draft: payers differ on
// procedure codes, modifiers and diagnosis rules, so the file is marked as a
// test interchange and must be checked with the payer's clearinghouse before
// it is sent. Pure (no imports) so the unit tests can load it.

export type ClaimProvider = {
  name: string
  npi: string | null
  taxId: string | null
  street: string
  city: string
  state: string
  zipcode: string
  phone: string
}

export type ClaimPayer = { name: string; payerId: string | null }

export type ClaimLine = {
  tripNumber: string
  /** yyyy-mm-dd */
  date: string | null
  passengerName: string
  /** Medicaid / member ID (the passenger's client code). */
  memberId: string | null
  /** yyyy-mm-dd */
  dob: string | null
  authorization: string | null
  spaceType: string | null
  miles: number
  perMile: number
  fixed: number
}

export type Edi837Input = {
  provider: ClaimProvider
  payer: ClaimPayer
  lines: ClaimLine[]
  /** Interchange control number, 1 - 999999999. */
  controlNumber: number
  createdAt: Date
}

/** HCPCS codes most state Medicaid NEMT programs use; a payer may want others. */
export const NEMT_CODES: Record<string, { code: string; label: string }> = {
  amb: { code: "A0100", label: "Non-emergency transport, taxi / ambulatory" },
  wch: { code: "A0130", label: "Non-emergency transport, wheelchair van" },
  str: { code: "T2005", label: "Non-emergency transport, stretcher van" },
  brk: { code: "A0100", label: "Non-emergency transport, taxi / ambulatory" },
}
export const MILEAGE_CODE = { code: "S0215", label: "Non-emergency transport mileage, per mile" }

/** Strip the separators this file uses and upper-case, as X12 receivers expect. */
function clean(v: string | null | undefined, max = 60): string {
  return (v ?? "")
    .replace(/[~*:^\r\n]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase()
    .slice(0, max)
}

const digits = (v: string | null | undefined) => (v ?? "").replace(/\D/g, "")
const pad = (v: string, n: number) => v.padEnd(n, " ").slice(0, n)
const two = (n: number) => String(n).padStart(2, "0")
const ymd = (iso: string) => iso.slice(0, 10).replace(/-/g, "")
const amount = (n: number) => (Math.round(n * 100) / 100).toFixed(2).replace(/\.00$/, "")

function splitName(full: string): { last: string; first: string } {
  const parts = full.trim().split(/\s+/).filter(Boolean)
  if (parts.length <= 1) return { last: parts[0] ?? "", first: "" }
  return { last: parts[parts.length - 1], first: parts.slice(0, -1).join(" ") }
}

/** Line charges for one trip: the base service and, when billed, the mileage. */
export function claimServices(line: ClaimLine): Array<{ code: string; charge: number; units: number }> {
  const out: Array<{ code: string; charge: number; units: number }> = []
  const base = NEMT_CODES[line.spaceType ?? ""] ?? NEMT_CODES.amb
  if (line.fixed > 0) out.push({ code: base.code, charge: line.fixed, units: 1 })
  const mileage = Math.round(line.miles * line.perMile * 100) / 100
  if (mileage > 0) out.push({ code: MILEAGE_CODE.code, charge: mileage, units: Math.round(line.miles * 10) / 10 })
  return out
}

/** What must be fixed (or added by hand) before the draft is usable; empty when nothing is known missing. */
export function claimIssues(input: Edi837Input): string[] {
  const issues: string[] = []
  const p = input.provider
  if (digits(p.npi).length !== 10) issues.push("Add your billing NPI under Dispatch Rules → Claim identifiers.")
  if (digits(p.taxId).length !== 9) issues.push("Add your tax ID (EIN) under Dispatch Rules → Claim identifiers.")
  if (!p.street || !p.city || !/^[A-Z]{2}$/i.test(p.state) || !/^\d{5}/.test(digits(p.zipcode)))
    issues.push("Add your billing address under Dispatch Rules → Claim identifiers.")
  if (!digits(p.phone)) issues.push("Add a billing contact phone under Dispatch Rules → Claim identifiers.")
  if (!input.payer.payerId) issues.push("Add this funding source's EDI payer ID under Contractor Sources.")
  const noMember = input.lines.filter((l) => !l.memberId).length
  if (noMember) issues.push(`${noMember} trip${noMember === 1 ? " has" : "s have"} no member ID (the passenger's client code).`)
  const noDob = input.lines.filter((l) => !l.dob).length
  if (noDob) issues.push(`${noDob} passenger${noDob === 1 ? " has" : "s have"} no date of birth.`)
  const unpriced = input.lines.filter((l) => claimServices(l).length === 0).length
  if (unpriced) issues.push(`${unpriced} trip${unpriced === 1 ? " has" : "s have"} no charge and ${unpriced === 1 ? "is" : "are"} left out.`)
  issues.push("Diagnosis codes aren't stored: add the HI segment your payer requires to each claim.")
  return issues
}

/** The 837P draft, one segment per line. Trips with no charge are left out. */
export function build837P(input: Edi837Input): string {
  const { provider: p, payer, createdAt } = input
  const ctl = String(Math.max(1, Math.min(999999999, Math.trunc(input.controlNumber)))).padStart(9, "0")
  const yy = String(createdAt.getUTCFullYear()).slice(2)
  const date8 = `${createdAt.getUTCFullYear()}${two(createdAt.getUTCMonth() + 1)}${two(createdAt.getUTCDate())}`
  const time4 = `${two(createdAt.getUTCHours())}${two(createdAt.getUTCMinutes())}`
  const sender = digits(p.taxId) || "SENDER"
  const receiver = clean(payer.payerId, 15) || "RECEIVER"
  const providerName = clean(p.name, 60)
  const payerName = clean(payer.name, 60)

  const body: string[] = []
  const seg = (...els: Array<string | number>) => body.push(els.join("*").replace(/\*+$/, ""))

  seg("ST", "837", "0001", "005010X222A1")
  seg("BHT", "0019", "00", ctl, date8, time4, "CH")
  seg("NM1", "41", "2", providerName, "", "", "", "", "46", sender)
  seg("PER", "IC", providerName, "TE", digits(p.phone))
  seg("NM1", "40", "2", payerName, "", "", "", "", "46", receiver)
  seg("HL", "1", "", "20", "1")
  seg("NM1", "85", "2", providerName, "", "", "", "", "XX", digits(p.npi))
  seg("N3", clean(p.street, 55))
  seg("N4", clean(p.city, 30), clean(p.state, 2), digits(p.zipcode))
  seg("REF", "EI", digits(p.taxId))

  let hl = 1
  for (const line of input.lines) {
    const services = claimServices(line)
    if (services.length === 0) continue
    hl += 1
    const name = splitName(line.passengerName)
    const total = services.reduce((s, x) => s + x.charge, 0)
    seg("HL", String(hl), "1", "22", "0")
    seg("SBR", "P", "18", "", "", "", "", "", "", "MC")
    seg("NM1", "IL", "1", clean(name.last, 60), clean(name.first, 35), "", "", "", "MI", clean(line.memberId, 80))
    if (line.dob) seg("DMG", "D8", ymd(line.dob), "U")
    seg("NM1", "PR", "2", payerName, "", "", "", "", "PI", receiver)
    seg("CLM", clean(line.tripNumber, 38), amount(total), "", "", "99:B:1", "Y", "A", "Y", "Y")
    if (line.authorization) seg("REF", "G1", clean(line.authorization, 50))
    services.forEach((s, i) => {
      seg("LX", String(i + 1))
      seg("SV1", `HC:${s.code}`, amount(s.charge), "UN", String(s.units), "", "", "1")
      if (line.date) seg("DTP", "472", "D8", ymd(line.date))
    })
  }
  seg("SE", String(body.length + 1), "0001")

  const isa = [
    "ISA", "00", pad("", 10), "00", pad("", 10),
    "ZZ", pad(sender, 15), "ZZ", pad(receiver, 15),
    `${yy}${two(createdAt.getUTCMonth() + 1)}${two(createdAt.getUTCDate())}`, time4,
    "^", "00501", ctl, "0", "T", ":",
  ].join("*")
  const gs = ["GS", "HC", sender, receiver, date8, time4, String(Number(ctl)), "X", "005010X222A1"].join("*")
  const ge = ["GE", "1", String(Number(ctl))].join("*")
  const iea = ["IEA", "1", ctl].join("*")
  return [isa, gs, ...body, ge, iea].map((s) => `${s}~`).join("\n") + "\n"
}
