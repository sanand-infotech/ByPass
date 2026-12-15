"use client"

import { guarded } from "@/lib/client/guard-action"

import { useMemo, useState, useSyncExternalStore, useTransition } from "react"
import { createPortal } from "react-dom"
import Link from "next/link"
import { usePathname, useSearchParams } from "next/navigation"
import { useAppRouter } from "@/hooks/use-app-router"
import { BadgeCheck, CircleAlert, Download, Info, Loader2, Printer, Receipt, ShieldCheck, Undo2 } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { DateRangeFilter } from "@/components/shared/date-range-filter"
import {
  addDaysIso,
  BILL_KIND_LABEL,
  BILL_TITLE,
  billNumber,
  priceLine,
  sumBy,
  toAmount,
  type BillKind,
} from "@/lib/billing/bill"
import type { BillData, BillDriver, BillLeg, BillParty, BillTripLine, DriverPayLine } from "@/lib/data/billing"
import { markTripsBilledAction } from "@/lib/actions/billing"
import { ClaimExport } from "@/components/reports/claim-export"
import { PaperLogo } from "@/components/brand/brand-logo"
import type { ReportDriverOption, ReportOption } from "@/lib/data/reports"
import { formatRange, type RangePreset } from "@/lib/dates/range"
import { zoneClock } from "@/lib/dates/zone"
import { legGaps } from "@/lib/reports/trip-legs"
import { formatSpaceType, formatTimeOrWillCall, formatTripType } from "@/lib/format/trip-display"

type Props = {
  kind: BillKind
  partyId?: number
  from: string
  to: string
  preset: RangePreset
  today: string
  orgName: string
  drivers: ReportDriverOption[]
  passengers: ReportOption[]
  fundingSources: ReportOption[]
  data: BillData | null
}

const PARTY_PARAM: Record<BillKind, string> = { source: "source", driver: "driver", passenger: "passenger" }

function money(n: number, currency = "INR") {
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(n)
  } catch {
    return `$${n.toFixed(2)}`
  }
}

function miles(n: number) {
  return n.toLocaleString("en-US", { maximumFractionDigits: 2 })
}

function longDate(iso: string) {
  if (!iso) return "—"
  const d = new Date(`${iso}T00:00:00Z`)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })
}

function csvCell(v: unknown) {
  const s = v == null ? "" : String(v)
  return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s
}

function downloadCsv(filename: string, rows: unknown[][]) {
  const blob = new Blob([rows.map((r) => r.map(csvCell).join(",")).join("\n")], { type: "text/csv;charset=utf-8" })
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

const noop = () => () => {}
/** True after hydration, so the print copy can portal into <body>. */
function useMounted() {
  return useSyncExternalStore(noop, () => true, () => false)
}

/**
 * Reports → Billing. Pick who to bill (a funding source, a driver or a
 * passenger) and a period; the bill is built from the trips in it and can be
 * printed / saved as PDF or downloaded as CSV. Bill number, dates, notes and
 * the rates for trips booked without charges are editable before printing.
 */
export function BillingView(props: Props) {
  const { kind, partyId, from, to, preset } = props
  const router = useAppRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()

  function navigate(mutate: (p: URLSearchParams) => void) {
    const params = new URLSearchParams(searchParams.toString())
    params.set("tab", "billing")
    mutate(params)
    router.push(`${pathname}?${params.toString()}`)
  }

  const chooseKind = (next: string) =>
    navigate((p) => {
      p.set("bill", next)
      for (const key of Object.values(PARTY_PARAM)) p.delete(key)
    })
  const chooseParty = (id: string) => navigate((p) => p.set(PARTY_PARAM[kind], id))

  const parties: Array<{ id: number; name: string }> =
    kind === "source" ? props.fundingSources : kind === "driver" ? props.drivers : props.passengers

  return (
    <div className="space-y-4">
      <Card className="print:hidden">
        <CardContent className="flex flex-wrap items-end gap-3 pt-4">
          <div className="flex flex-col gap-1">
            <Label className="text-muted-foreground text-xs font-medium">Period</Label>
            <DateRangeFilter from={from} to={to} preset={preset} />
          </div>
          <div className="flex flex-col gap-1">
            <Label className="text-muted-foreground text-xs font-medium">Bill to</Label>
            <Select value={kind} onValueChange={chooseKind}>
              <SelectTrigger className="w-44" aria-label="Bill to">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(BILL_KIND_LABEL) as BillKind[]).map((k) => (
                  <SelectItem key={k} value={k}>
                    {BILL_KIND_LABEL[k]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-col gap-1">
            <Label className="text-muted-foreground text-xs font-medium">{BILL_KIND_LABEL[kind]}</Label>
            <Select value={partyId ? String(partyId) : ""} onValueChange={chooseParty}>
              <SelectTrigger className="w-60" aria-label={BILL_KIND_LABEL[kind]}>
                <SelectValue placeholder={`Choose a ${BILL_KIND_LABEL[kind].toLowerCase()}`} />
              </SelectTrigger>
              <SelectContent>
                {parties.map((p) => (
                  <SelectItem key={p.id} value={String(p.id)}>
                    {p.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      {!partyId || !props.data?.party ? (
        <Card className="print:hidden">
          <CardContent className="flex flex-col items-center gap-2 py-14 text-center">
            <span className="bg-primary/10 text-primary flex size-11 items-center justify-center rounded-2xl">
              <Receipt className="size-5" />
            </span>
            <p className="font-medium">
              {partyId ? `That ${BILL_KIND_LABEL[kind].toLowerCase()} wasn't found` : `Choose a ${BILL_KIND_LABEL[kind].toLowerCase()} to bill`}
            </p>
            <p className="text-muted-foreground max-w-md text-sm">
              {kind === "driver"
                ? "A driver statement lists the driver's completed trips in the period with the payout computed for each."
                : "The invoice lists every trip in the period that wasn't cancelled, priced at the trip's own charges."}
            </p>
            {parties.length === 0 ? (
              <p className="text-muted-foreground text-sm">
                {kind === "source" ? (
                  <>
                    No contractor sources yet. <Link className="text-primary underline" href="/contractor-sources">Add one</Link>.
                  </>
                ) : (
                  `No ${BILL_KIND_LABEL[kind].toLowerCase()}s yet.`
                )}
              </p>
            ) : null}
          </CardContent>
        </Card>
      ) : (
        <BillEditor
          key={`${kind}-${partyId}-${from}-${to}`}
          {...props}
          partyId={partyId}
          data={props.data}
        />
      )}
    </div>
  )
}

type EditorProps = Props & { partyId: number; data: BillData }

function BillEditor({ kind, partyId, from, to, today, orgName, data }: EditorProps) {
  const mounted = useMounted()
  const [number, setNumber] = useState(() => billNumber(kind, partyId, from, to))
  const [issued, setIssued] = useState(today)
  const [due, setDue] = useState(() => addDaysIso(today, kind === "driver" ? 7 : 30))
  const [notes, setNotes] = useState(
    kind === "driver"
      ? "Payout for the completed trips listed above. Contact dispatch within 7 days about any discrepancy."
      : "Payment due within 30 days. Please quote the invoice number with your payment."
  )
  const [completedOnly, setCompletedOnly] = useState(true)
  const [showService, setShowService] = useState(true)
  const startRates = data.kind === "driver" ? null : data.defaultRates
  const [perMile, setPerMile] = useState(startRates && startRates.perMile > 0 ? startRates.perMile.toFixed(2) : "")
  const [fixed, setFixed] = useState(startRates && startRates.fixed > 0 ? startRates.fixed.toFixed(2) : "")
  const [billing, startBilling] = useTransition()
  const router = useAppRouter()

  const clock = (iso: string | null) => (!iso ? "—" : mounted ? zoneClock(iso, data.timeZone) : "…")
  const meta: Meta = { number, issued, due, notes, from, to, orgName, kind, issuer: data.issuer, clock, showService }

  const trips = useMemo(() => {
    if (data.kind === "driver") return []
    const defaults = { perMile: toAmount(perMile), fixed: toAmount(fixed) }
    return data.trips
      .filter((t) => !completedOnly || t.status === "completed")
      .map((t) => ({ ...t, priced: priceLine(t, defaults) }))
  }, [data, completedOnly, perMile, fixed])

  const doc =
    data.kind === "driver" ? (
      <DriverStatement meta={meta} party={data.party} lines={data.pay} currency={data.currency} drivers={data.drivers} />
    ) : (
      <TripInvoice
        meta={meta}
        party={data.party}
        lines={trips}
        currency={data.currency}
        copay={data.kind === "source" ? data.copay : null}
        drivers={data.drivers}
      />
    )

  function exportCsv() {
    const name = `${number || "bill"}.csv`
    const csvClock = (iso: string | null) => (iso ? zoneClock(iso, data.timeZone) : "")
    if (data.kind === "driver") {
      downloadCsv(name, [
        ["Date", "Trip #", "Passenger", "Pickup", "Drop-off", "Miles", "Base", "Distance", "Extras", "Adjustments", "Deductions", "Net", "Paid", "Status", ...SERVICE_CSV_HEADER],
        ...data.pay.map((l) => [
          l.date ?? "",
          l.tripNumber,
          l.passengerName,
          l.pickup,
          l.dropoff,
          l.miles,
          l.base.toFixed(2),
          l.distance.toFixed(2),
          l.extras.toFixed(2),
          l.adjustments.toFixed(2),
          l.deductions.toFixed(2),
          l.net.toFixed(2),
          l.paid.toFixed(2),
          !l.computed ? "Not computed" : l.isPaid ? "Paid" : "Unpaid",
          ...serviceCsv(l.legs, l.verified, l.tripId !== 0, csvClock),
        ]),
        [],
        ["Total net", sumBy(data.pay, (l) => l.net).toFixed(2)],
        ["Paid", sumBy(data.pay, (l) => l.paid).toFixed(2)],
        ["Balance due", (sumBy(data.pay, (l) => l.net) - sumBy(data.pay, (l) => l.paid)).toFixed(2)],
      ])
      return
    }
    downloadCsv(name, [
      ["Date", "Pickup time", "Trip #", "Passenger", "Client code", "Authorization", "Contractor source", "Driver", "Pickup", "Drop-off", "Trip type", "Space", "Miles", "Rate per mile", "Fixed charge", "Amount", ...SERVICE_CSV_HEADER],
      ...trips.map((t) => [
        t.date ?? "",
        t.time ?? "",
        t.tripNumber,
        t.passengerName,
        t.clientCode ?? "",
        t.authorization ?? "",
        t.fundingSourceName ?? "",
        t.driverName ?? "",
        t.pickup,
        t.dropoff,
        formatTripType(t.tripType),
        formatSpaceType(t.spaceType),
        t.priced.miles,
        t.priced.perMile.toFixed(2),
        t.priced.fixed.toFixed(2),
        t.priced.amount.toFixed(2),
        ...serviceCsv(t.legs, t.verified, true, csvClock),
      ]),
      [],
      ["Total", "", "", "", "", "", "", "", "", "", "", "", sumBy(trips, (t) => t.priced.miles), "", "", sumBy(trips, (t) => t.priced.amount).toFixed(2)],
    ])
  }

  const unpriced = data.kind === "driver" ? 0 : trips.filter((t) => !t.profile && !(t.perMile ?? 0) && !(t.fixed ?? 0)).length
  const unbilled = trips.filter((t) => !t.billedAt)
  const billedCount = trips.length - unbilled.length

  function markBilled(billed: boolean) {
    const ids = (billed ? unbilled : trips.filter((t) => t.billedAt)).map((t) => t.tripId)
    if (ids.length === 0) return
    startBilling(async () => {
      const r = await guarded(markTripsBilledAction)(ids, billed, number)
      if (!r.ok) toast.error(r.error)
      else {
        toast.success(r.message)
        router.refresh()
      }
    })
  }
  const notComputed = data.kind === "driver" ? data.pay.filter((l) => !l.computed).length : 0
  const serviceLines = data.kind === "driver" ? data.pay.filter((l) => l.tripId !== 0) : trips
  const verifiable = serviceLines.length
  const verifiedCount = serviceLines.filter((l) => l.verified).length
  const openTrips = data.kind === "driver" ? 0 : data.trips.filter((t) => t.status !== "completed").length

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="min-w-0 print:hidden">{doc}</div>
      {mounted ? createPortal(<div className="print-only hidden print:block">{doc}</div>, document.body) : null}

      <div className="space-y-4 print:hidden">
        <Card>
          <CardContent className="space-y-3 pt-4">
            <div className="flex gap-2">
              <Button className="flex-1" onClick={() => window.print()}>
                <Printer className="size-4" />
                Print / save PDF
              </Button>
              <Button variant="outline" onClick={exportCsv}>
                <Download className="size-4" />
                CSV
              </Button>
            </div>
            {data.kind === "source" && data.claim ? (
              <ClaimExport
                fileName={number}
                orgName={orgName}
                payerName={data.party?.name ?? "Payer"}
                claim={data.claim}
                lines={trips.map((t) => ({
                  tripNumber: t.tripNumber,
                  date: t.date,
                  passengerName: t.passengerName,
                  memberId: t.clientCode,
                  dob: t.dob,
                  authorization: t.authorization,
                  spaceType: t.spaceType,
                  miles: t.priced.miles,
                  perMile: t.priced.perMile,
                  fixed: t.priced.fixed,
                }))}
              />
            ) : null}
            <div className="space-y-1.5">
              <Label htmlFor="bill-number">{kind === "driver" ? "Statement number" : "Invoice number"}</Label>
              <Input id="bill-number" value={number} onChange={(e) => setNumber(e.target.value)} />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1.5">
                <Label htmlFor="bill-issued">Issued</Label>
                <Input id="bill-issued" type="date" value={issued} onChange={(e) => setIssued(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="bill-due">{kind === "driver" ? "Pay by" : "Due"}</Label>
                <Input id="bill-due" type="date" value={due} onChange={(e) => setDue(e.target.value)} />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="bill-notes">Notes</Label>
              <Textarea id="bill-notes" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="space-y-3 pt-4">
            <div className="flex items-start justify-between gap-3">
              <Label htmlFor="bill-service" className="flex-col items-start gap-0.5 font-normal">
                <span className="text-sm font-medium">Service record</span>
                <span className="text-muted-foreground text-xs">
                  Driver, actual pickup and drop-off times and the passenger&apos;s signature under each trip, plus signatures at the end.
                </span>
              </Label>
              <Switch id="bill-service" checked={showService} onCheckedChange={setShowService} />
            </div>
            <p className="flex items-center gap-1.5 text-xs">
              {verifiedCount === verifiable ? (
                <ShieldCheck className="size-3.5 shrink-0 text-emerald-600" />
              ) : (
                <CircleAlert className="size-3.5 shrink-0 text-amber-600" />
              )}
              <span>
                {verifiedCount} of {verifiable} trip{verifiable === 1 ? "" : "s"} fully verified
              </span>
            </p>
            {!data.signatureImages ? (
              <p className="text-muted-foreground text-xs">
                This period has too many trips to include signature pictures; each leg still shows signed or e-verified. Choose a shorter period to print them.
              </p>
            ) : null}
            {data.issuer.length === 0 ? (
              <p className="text-muted-foreground text-xs">
                Add your billing address, phone, NPI and Tax ID in{" "}
                <Link className="text-primary underline" href="/dispatch-rules">
                  Dispatch rules
                </Link>{" "}
                so they print in the From block.
              </p>
            ) : null}
          </CardContent>
        </Card>

        {data.kind !== "driver" ? (
          <Card>
            <CardContent className="space-y-3 pt-4">
              <div className="flex items-start justify-between gap-3">
                <Label htmlFor="bill-completed" className="flex-col items-start gap-0.5 font-normal">
                  <span className="text-sm font-medium">Completed trips only</span>
                  {openTrips > 0 ? (
                    <span className="text-muted-foreground text-xs">
                      {openTrips} trip{openTrips === 1 ? " is" : "s are"} not completed yet
                    </span>
                  ) : null}
                </Label>
                <Switch id="bill-completed" checked={completedOnly} onCheckedChange={setCompletedOnly} />
              </div>
              <div>
                <p className="text-sm font-medium">Rates for trips without charges</p>
                <p className="text-muted-foreground text-xs">
                  Used only where a trip has no rate or fixed charge of its own.
                </p>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1.5">
                  <Label htmlFor="bill-rate">Per mile ($)</Label>
                  <Input id="bill-rate" inputMode="decimal" placeholder="0.00" value={perMile} onChange={(e) => setPerMile(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="bill-fixed">Fixed ($)</Label>
                  <Input id="bill-fixed" inputMode="decimal" placeholder="0.00" value={fixed} onChange={(e) => setFixed(e.target.value)} />
                </div>
              </div>
              {unpriced > 0 ? (
                <p className="text-muted-foreground flex gap-1.5 text-xs">
                  <Info className="mt-px size-3.5 shrink-0" />
                  {unpriced} trip{unpriced === 1 ? " has" : "s have"} no charges set on the trip.
                </p>
              ) : null}
              {data.defaultRates.perMile > 0 || data.defaultRates.fixed > 0 ? (
                <p className="text-muted-foreground text-xs">Filled in from {kind === "source" ? "the funding source's rate card or " : ""}your default rates.</p>
              ) : null}
            </CardContent>
          </Card>
        ) : null}

        {data.kind !== "driver" && data.billingEnabled && trips.length > 0 ? (
          <Card>
            <CardContent className="space-y-3 pt-4">
              <div>
                <p className="text-sm font-medium">Billing status</p>
                <p className="text-muted-foreground text-xs">
                  {billedCount === 0
                    ? "None of these trips is marked billed yet."
                    : billedCount === trips.length
                      ? "All of these trips are marked billed."
                      : `${billedCount} of ${trips.length} trips are marked billed.`}{" "}
                  Funding sources that lock charges keep billed trips&apos; charges from changing.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {unbilled.length > 0 ? (
                  <Button size="sm" onClick={() => markBilled(true)} disabled={billing}>
                    {billing ? <Loader2 className="size-4 animate-spin" /> : <BadgeCheck className="size-4" />}
                    Mark {unbilled.length} as billed
                  </Button>
                ) : null}
                {billedCount > 0 ? (
                  <Button size="sm" variant="outline" onClick={() => markBilled(false)} disabled={billing}>
                    <Undo2 className="size-4" />
                    Undo billed
                  </Button>
                ) : null}
              </div>
            </CardContent>
          </Card>
        ) : notComputed > 0 ? (
          <Card>
            <CardContent className="text-muted-foreground flex gap-2 pt-4 text-sm">
              <Info className="mt-0.5 size-4 shrink-0" />
              <p>
                {notComputed} completed trip{notComputed === 1 ? " has" : "s have"} no payout computed yet, so{" "}
                {notComputed === 1 ? "it shows" : "they show"} $0.00. Compute them in{" "}
                <Link className="text-primary underline" href="/payment-run">
                  Payment run
                </Link>
                .
              </p>
            </CardContent>
          </Card>
        ) : null}
      </div>
    </div>
  )
}

type Meta = {
  number: string
  issued: string
  due: string
  notes: string
  from: string
  to: string
  orgName: string
  kind: BillKind
  issuer: Array<{ label: string; value: string }>
  /** Formats an actual time in the org's zone. */
  clock: (iso: string | null) => string
  showService: boolean
}

/** The printable sheet. Always light "paper", in both themes and in print. */
function Paper({ meta, party, children }: { meta: Meta; party: BillParty | null; children: React.ReactNode }) {
  return (
    <article className="rounded-2xl border border-neutral-200 bg-white p-6 text-[13px] text-neutral-900 shadow-sm sm:p-10 print:rounded-none print:border-0 print:p-0 print:shadow-none">
      <header className="flex flex-wrap items-start justify-between gap-6 border-b border-neutral-200 pb-6">
        <PaperLogo className="h-9 w-auto" />
        <div className="text-right">
          <p className="text-2xl font-semibold tracking-tight">{BILL_TITLE[meta.kind]}</p>
          <p className="font-mono text-neutral-600">{meta.number}</p>
        </div>
      </header>

      <section className="grid gap-6 border-b border-neutral-200 py-6 sm:grid-cols-3">
        <div>
          <p className="mb-1 text-[11px] font-semibold tracking-wider text-neutral-500 uppercase">
            {meta.kind === "driver" ? "Pay to" : "Bill to"}
          </p>
          <p className="font-semibold">{party?.name ?? "—"}</p>
          <dl className="mt-1 space-y-0.5 text-neutral-600">
            {party?.details.map((d) => (
              <div key={d.label} className="flex gap-1.5">
                <dt className="text-neutral-400">{d.label}:</dt>
                <dd className="break-words">{d.value}</dd>
              </div>
            ))}
          </dl>
        </div>
        <div>
          <p className="mb-1 text-[11px] font-semibold tracking-wider text-neutral-500 uppercase">From</p>
          <p className="font-semibold">{meta.orgName}</p>
          {meta.issuer.length > 0 ? (
            <dl className="mt-1 space-y-0.5 text-neutral-600">
              {meta.issuer.map((d) => (
                <div key={d.label} className="flex gap-1.5">
                  <dt className="text-neutral-400">{d.label}:</dt>
                  <dd className="break-words">{d.value}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="text-neutral-600">Dispatch &amp; billing</p>
          )}
        </div>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 self-start sm:justify-self-end">
          <dt className="text-neutral-500">Service period</dt>
          <dd className="text-right font-medium whitespace-nowrap">{formatRange(meta.from, meta.to)}</dd>
          <dt className="text-neutral-500">Issued</dt>
          <dd className="text-right font-medium">{longDate(meta.issued)}</dd>
          <dt className="text-neutral-500">{meta.kind === "driver" ? "Pay by" : "Due"}</dt>
          <dd className="text-right font-medium">{longDate(meta.due)}</dd>
        </dl>
      </section>

      {children}

      {meta.notes.trim() ? (
        <section className="mt-8 border-t border-neutral-200 pt-4">
          <p className="mb-1 text-[11px] font-semibold tracking-wider text-neutral-500 uppercase">Notes</p>
          <p className="whitespace-pre-wrap text-neutral-700">{meta.notes}</p>
        </section>
      ) : null}
    </article>
  )
}

const TH = "px-2 py-2 text-left text-[11px] font-semibold tracking-wider text-neutral-500 uppercase"
const TD = "px-2 py-2 align-top"
const NUM = "text-right tabular-nums whitespace-nowrap"

function Totals({ rows }: { rows: Array<{ label: string; value: string; strong?: boolean }> }) {
  return (
    <dl className="mt-4 ml-auto grid w-full max-w-xs grid-cols-[1fr_auto] gap-x-6 gap-y-1.5 break-inside-avoid">
      {rows.map((r) => (
        <div key={r.label} className={`contents ${r.strong ? "text-base font-semibold" : ""}`}>
          <dt className={r.strong ? "border-t border-neutral-300 pt-2" : "text-neutral-500"}>{r.label}</dt>
          <dd className={`${NUM} ${r.strong ? "border-t border-neutral-300 pt-2" : ""}`}>{r.value}</dd>
        </div>
      ))}
    </dl>
  )
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="py-10 text-center text-neutral-500">{children}</p>
}

function TripInvoice({
  meta,
  party,
  lines,
  currency,
  copay,
  drivers,
}: {
  meta: Meta
  party: BillParty | null
  lines: Array<BillTripLine & { priced: ReturnType<typeof priceLine> }>
  currency: string
  /** Co-pay per trip the passenger pays, taken off the funding source's total. */
  copay?: number | null
  drivers: BillDriver[]
}) {
  const subtotal = sumBy(lines, (l) => l.priced.amount)
  const copayTotal = copay ? Math.min(subtotal, Math.round(copay * lines.length * 100) / 100) : 0
  const total = Math.round((subtotal - copayTotal) * 100) / 100
  const totalMiles = sumBy(lines, (l) => l.priced.miles)
  const showPassenger = meta.kind === "source"
  return (
    <Paper meta={meta} party={party}>
      {lines.length === 0 ? (
        <Empty>No billable trips in this period.</Empty>
      ) : (
        <div className="-mx-2 mt-4 overflow-x-auto print:overflow-visible">
          <table className="w-full border-collapse">
            <thead className="border-b border-neutral-300">
              <tr>
                <th className={TH}>Date</th>
                <th className={TH}>Trip</th>
                <th className={TH}>{showPassenger ? "Passenger" : "Funding"}</th>
                <th className={TH}>Route</th>
                <th className={`${TH} ${NUM}`}>Miles</th>
                <th className={`${TH} ${NUM}`}>Rate</th>
                <th className={`${TH} ${NUM}`}>Fixed</th>
                <th className={`${TH} ${NUM}`}>Amount</th>
              </tr>
            </thead>
            {lines.map((l) => (
              <tbody key={l.tripId} className="border-b border-neutral-100 break-inside-avoid">
                <tr>
                  <td className={`${TD} whitespace-nowrap`}>
                    {longDate(l.date ?? "")}
                    <span className="block text-neutral-500">{formatTimeOrWillCall(l.time)}</span>
                  </td>
                  <td className={TD}>
                    <span className="font-mono whitespace-nowrap">{l.tripNumber}</span>
                    <span className="block text-neutral-500">
                      {formatTripType(l.tripType)} · {formatSpaceType(l.spaceType)}
                    </span>
                    {l.authorization ? <span className="block text-neutral-500">Auth {l.authorization}</span> : null}
                  </td>
                  <td className={TD}>
                    {showPassenger ? (
                      <>
                        {l.passengerName}
                        {l.clientCode ? <span className="block text-neutral-500">ID {l.clientCode}</span> : null}
                      </>
                    ) : (
                      (l.fundingSourceName ?? "Private pay")
                    )}
                  </td>
                  <td className={`${TD} min-w-48`}>
                    {l.pickup}
                    <span className="block text-neutral-500">→ {l.dropoff}</span>
                  </td>
                  <td className={`${TD} ${NUM}`}>{miles(l.priced.miles)}</td>
                  {l.priced.profile ? (
                    <td className={`${TD} ${NUM}`} colSpan={2}>
                      <span className="text-neutral-500">Rate profile</span>
                      <span className="block text-[11px] text-neutral-400">{l.priced.profile}</span>
                    </td>
                  ) : (
                    <>
                      <td className={`${TD} ${NUM}`}>
                        {money(l.priced.perMile, currency)}
                        {l.priced.usedDefault ? <span className="block text-[11px] text-neutral-400">default</span> : null}
                      </td>
                      <td className={`${TD} ${NUM}`}>{money(l.priced.fixed, currency)}</td>
                    </>
                  )}
                  <td className={`${TD} ${NUM} font-medium`}>{money(l.priced.amount, currency)}</td>
                </tr>
                {meta.showService ? (
                  <ServiceRow colSpan={8} legs={l.legs} verified={l.verified} driverName={l.driverName} clock={meta.clock} />
                ) : null}
              </tbody>
            ))}
          </table>
        </div>
      )}
      <Totals
        rows={[
          { label: "Trips", value: String(lines.length) },
          { label: "Billable miles", value: miles(totalMiles) },
          { label: "Subtotal", value: money(subtotal, currency) },
          ...(copayTotal > 0
            ? [{ label: `Less passenger co-pay (${lines.length} × ${money(copay ?? 0, currency)})`, value: `−${money(copayTotal, currency)}` }]
            : []),
          { label: "Total due", value: money(total, currency), strong: true },
        ]}
      />
      {meta.showService && lines.length > 0 ? <Verification meta={meta} lines={lines} drivers={drivers} /> : null}
    </Paper>
  )
}

function DriverStatement({
  meta,
  party,
  lines,
  currency,
  drivers,
}: {
  meta: Meta
  party: BillParty | null
  lines: DriverPayLine[]
  currency: string
  drivers: BillDriver[]
}) {
  const gross = sumBy(lines, (l) => l.gross)
  const deductions = sumBy(lines, (l) => l.deductions)
  const net = sumBy(lines, (l) => l.net)
  const paid = sumBy(lines, (l) => l.paid)
  return (
    <Paper meta={meta} party={party}>
      {lines.length === 0 ? (
        <Empty>No completed trips for this driver in this period.</Empty>
      ) : (
        <div className="-mx-2 mt-4 overflow-x-auto print:overflow-visible">
          <table className="w-full border-collapse text-[12px]">
            <thead className="border-b border-neutral-300">
              <tr>
                <th className={TH}>Date</th>
                <th className={TH}>Trip</th>
                <th className={TH}>Route</th>
                <th className={`${TH} ${NUM}`}>Miles</th>
                <th className={`${TH} ${NUM}`}>Base</th>
                <th className={`${TH} ${NUM}`}>Distance</th>
                <th className={`${TH} ${NUM}`}>Extras</th>
                <th className={`${TH} ${NUM}`}>Adj. / Ded.</th>
                <th className={`${TH} ${NUM}`}>Net</th>
              </tr>
            </thead>
            {lines.map((l, i) => (
              <tbody key={`${l.tripId}-${i}`} className="border-b border-neutral-100 break-inside-avoid">
                <tr>
                  <td className={`${TD} whitespace-nowrap`}>{longDate(l.date ?? "")}</td>
                  <td className={TD}>
                    <span className="font-mono whitespace-nowrap">{l.tripNumber}</span>
                    <span className="block text-neutral-500">{l.passengerName}</span>
                  </td>
                  <td className={`${TD} min-w-36`}>
                    {l.pickup}
                    <span className="block text-neutral-500">→ {l.dropoff}</span>
                  </td>
                  <td className={`${TD} ${NUM}`}>{miles(l.miles)}</td>
                  <td className={`${TD} ${NUM}`}>{money(l.base, currency)}</td>
                  <td className={`${TD} ${NUM}`}>{money(l.distance, currency)}</td>
                  <td className={`${TD} ${NUM}`}>{money(l.extras, currency)}</td>
                  <td className={`${TD} ${NUM}`}>
                    {money(l.adjustments, currency)}
                    <span className="block text-neutral-500">−{money(l.deductions, currency)}</span>
                  </td>
                  <td className={`${TD} ${NUM} font-medium`}>
                    {money(l.net, currency)}
                    <span className="block text-[11px] font-normal text-neutral-500">
                      {!l.computed ? "Not computed" : l.isPaid ? "Paid" : "Unpaid"}
                    </span>
                  </td>
                </tr>
                {meta.showService && l.tripId !== 0 ? (
                  <ServiceRow colSpan={9} legs={l.legs} verified={l.verified} clock={meta.clock} />
                ) : null}
              </tbody>
            ))}
          </table>
        </div>
      )}
      <Totals
        rows={[
          { label: "Trips", value: String(lines.filter((l) => l.tripId).length) },
          { label: "Gross earnings", value: money(gross, currency) },
          { label: "Deductions", value: `−${money(deductions, currency)}` },
          { label: "Net earnings", value: money(net, currency) },
          { label: "Already paid", value: `−${money(paid, currency)}` },
          { label: "Balance due", value: money(Math.max(0, net - paid), currency), strong: true },
        ]}
      />
      {meta.showService && lines.length > 0 ? (
        <Verification meta={meta} lines={lines.filter((l) => l.tripId !== 0)} drivers={drivers} />
      ) : null}
    </Paper>
  )
}

const LEG_LABEL = { outbound: "Outbound", return: "Return" } as const

/** Under each trip: who drove it, when the passenger was actually picked up and dropped off, and their signature. */
function ServiceRow({
  colSpan,
  legs,
  verified,
  driverName,
  clock,
}: {
  colSpan: number
  legs: BillLeg[]
  verified: boolean
  /** Shown on invoices; a driver statement is already about one driver. */
  driverName?: string | null
  clock: (iso: string | null) => string
}) {
  return (
    <tr>
      <td colSpan={colSpan} className="px-2 pt-0 pb-2.5">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 rounded-md bg-neutral-50 px-2.5 py-1.5 text-[11px] text-neutral-600 print:bg-transparent print:px-0">
          {driverName !== undefined ? (
            <span>
              Driver <span className="font-medium text-neutral-800">{driverName ?? "Unassigned"}</span>
            </span>
          ) : null}
          {legs.map((leg) => (
            <span key={leg.kind} className="inline-flex flex-wrap items-center gap-x-1.5">
              {legs.length > 1 ? <span className="font-semibold text-neutral-700">{LEG_LABEL[leg.kind]}</span> : null}
              <span>
                Picked up <span className="font-medium text-neutral-800 tabular-nums">{leg.actualPickup ? clock(leg.actualPickup) : "not recorded"}</span>
              </span>
              <span>·</span>
              <span>
                Dropped off <span className="font-medium text-neutral-800 tabular-nums">{leg.actualDropoff ? clock(leg.actualDropoff) : "not recorded"}</span>
              </span>
              <span>·</span>
              {leg.signatureImage ? (
                // eslint-disable-next-line @next/next/no-img-element -- inline data: URL from the database
                <img src={leg.signatureImage} alt="Passenger signature" className="h-7 max-w-28 rounded border border-neutral-200 bg-white object-contain" />
              ) : leg.signature ? (
                <span className="font-medium text-neutral-800">Passenger signed</span>
              ) : leg.verifiedAt ? (
                <span className="font-medium text-neutral-800">E-verified {clock(leg.verifiedAt)}</span>
              ) : (
                <span className="text-amber-700">No passenger signature</span>
              )}
            </span>
          ))}
          <span className={`ml-auto inline-flex items-center gap-1 font-medium ${verified ? "text-emerald-700" : "text-amber-700"}`}>
            {verified ? <ShieldCheck className="size-3.5" aria-hidden /> : <CircleAlert className="size-3.5" aria-hidden />}
            {verified ? "Verified" : "Not verified"}
          </span>
        </div>
      </td>
    </tr>
  )
}

/** After the totals: how many trips are verified, which are not and why, the drivers' signatures and a certification line. */
function Verification({
  meta,
  lines,
  drivers,
}: {
  meta: Meta
  lines: Array<{ tripNumber: string; status?: string | null; legs: BillLeg[]; verified: boolean }>
  drivers: BillDriver[]
}) {
  const unverified = lines.filter((l) => !l.verified)
  const statement = meta.kind === "driver"
  return (
    <section className="mt-8 space-y-5 border-t border-neutral-200 pt-5 break-inside-avoid">
      <div>
        <p className="mb-1 text-[11px] font-semibold tracking-wider text-neutral-500 uppercase">Service verification</p>
        <p className="text-neutral-700">
          <span className="font-semibold">
            {lines.length - unverified.length} of {lines.length}
          </span>{" "}
          trip{lines.length === 1 ? "" : "s"} verified: completed, with the actual pickup and drop-off recorded by the driver and the passenger&apos;s
          signature or in-app confirmation on every leg.
        </p>
        {unverified.length > 0 ? (
          <ul className="mt-1.5 space-y-0.5 text-[12px] text-neutral-600">
            {unverified.slice(0, 15).map((l, i) => {
              const perLeg = l.legs
                .map((leg) => ({ leg, gaps: legGaps(leg) }))
                .filter((x) => x.gaps.length > 0)
                .map((x) => `${l.legs.length > 1 ? `${LEG_LABEL[x.leg.kind].toLowerCase()} ` : ""}missing ${x.gaps.join(", ")}`)
              const reason =
                l.status && l.status !== "completed"
                  ? "not completed"
                  : perLeg.length > 0
                    ? perLeg.join("; ")
                    : "no service record"
              return (
                <li key={`${l.tripNumber}-${i}`}>
                  <span className="font-mono whitespace-nowrap">{l.tripNumber}</span>: {reason}
                </li>
              )
            })}
            {unverified.length > 15 ? <li>and {unverified.length - 15} more</li> : null}
          </ul>
        ) : null}
      </div>

      {drivers.length > 0 ? (
        <div>
          <p className="mb-2 text-[11px] font-semibold tracking-wider text-neutral-500 uppercase">
            {statement ? "Driver acknowledgment" : drivers.length === 1 ? "Driver" : "Drivers"}
          </p>
          <div className="grid gap-4 sm:grid-cols-2 print:grid-cols-2">
            {drivers.map((d) => (
              <div key={d.id} className="flex items-end gap-3 break-inside-avoid">
                <div className="flex h-14 w-44 shrink-0 items-end border-b border-neutral-400 pb-1">
                  {d.signature ? (
                    // eslint-disable-next-line @next/next/no-img-element -- inline data: URL from the database
                    <img src={d.signature} alt={`${d.name}'s signature`} className="h-12 w-full object-contain object-left-bottom" />
                  ) : (
                    <span className="text-[11px] text-neutral-400">No signature on file</span>
                  )}
                </div>
                <div className="min-w-0 text-[12px]">
                  <p className="font-medium">{d.name}</p>
                  {d.license ? <p className="text-neutral-500">Licence {d.license}</p> : null}
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      <div>
        <p className="mb-1 text-[11px] font-semibold tracking-wider text-neutral-500 uppercase">Certification</p>
        <p className="text-[12px] text-neutral-700">
          {statement
            ? `${meta.orgName} certifies that the trips listed were completed by this driver and that the amounts shown are the payouts computed for them.`
            : `${meta.orgName} certifies that the transportation services listed were provided on the dates and at the times shown.`}
        </p>
        <div className="mt-6 grid gap-6 sm:grid-cols-2 print:grid-cols-2">
          <div>
            <div className="h-8 border-b border-neutral-400" />
            <p className="mt-1 text-[11px] text-neutral-500">Authorized signature, {meta.orgName}</p>
          </div>
          <div>
            <div className="h-8 border-b border-neutral-400" />
            <p className="mt-1 text-[11px] text-neutral-500">Date</p>
          </div>
        </div>
      </div>
    </section>
  )
}

const SERVICE_CSV_HEADER = [
  "Actual pickup",
  "Actual drop-off",
  "Passenger signature",
  "Return actual pickup",
  "Return actual drop-off",
  "Return passenger signature",
  "Verified",
]

function legSignatureText(leg: BillLeg | undefined, clock: (iso: string | null) => string): string {
  if (!leg) return ""
  if (leg.signature) return "Signed"
  if (leg.verifiedAt) return `E-verified ${clock(leg.verifiedAt)}`
  return "None"
}

/** The service-record CSV cells: outbound leg, return leg, verified. */
function serviceCsv(legs: BillLeg[], verified: boolean, isTrip: boolean, clock: (iso: string | null) => string): string[] {
  if (!isTrip) return SERVICE_CSV_HEADER.map(() => "")
  const out = legs.find((l) => l.kind === "outbound")
  const back = legs.find((l) => l.kind === "return")
  return [
    clock(out?.actualPickup ?? null),
    clock(out?.actualDropoff ?? null),
    legSignatureText(out, clock),
    back ? clock(back.actualPickup) : "",
    back ? clock(back.actualDropoff) : "",
    back ? legSignatureText(back, clock) : "",
    verified ? "Yes" : "No",
  ]
}
