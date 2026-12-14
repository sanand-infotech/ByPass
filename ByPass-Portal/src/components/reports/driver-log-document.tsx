"use client"

import { useSyncExternalStore } from "react"
import Link from "next/link"
import { ArrowLeft, Printer } from "lucide-react"

import { Button } from "@/components/ui/button"
import type { DriverLogLeg, DriverLogSheet } from "@/lib/data/driver-log"
import { formatTimeOrWillCall } from "@/lib/format/trip-display"
import { PaperLogo } from "@/components/brand/brand-logo"
import { formatRange } from "@/lib/dates/range"
import { zoneClock } from "@/lib/dates/zone"

const money = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD" })
const longDate = (d: string) =>
  new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" })

// Times are formatted on the client only, so ICU differences between server
// and browser can never cause a hydration mismatch.
const subscribe = () => () => {}
function useMounted() {
  return useSyncExternalStore(subscribe, () => true, () => false)
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="text-[10px] font-semibold tracking-wide text-neutral-500 uppercase">{label}</p>
      <p className="truncate border-b border-neutral-300 pb-0.5 text-[12px] font-medium">{children}</p>
    </div>
  )
}

function legTime(l: DriverLogLeg) {
  if (l.kind === "return") return `Return · ${formatTimeOrWillCall(l.pickupTime)}`
  return l.appointmentTime ? formatTimeOrWillCall(l.appointmentTime) : `Pickup ${formatTimeOrWillCall(l.pickupTime)}`
}

function Sheet({ sheet, orgName, timeZone }: { sheet: DriverLogSheet; orgName: string; timeZone: string }) {
  const v = sheet.vehicle
  const clock = (iso: string | null) => zoneClock(iso, timeZone)
  return (
    <section className="driver-log-sheet mx-auto mb-8 w-full max-w-[1100px] rounded-lg border border-neutral-300 bg-white p-5 text-neutral-900 shadow-sm print:mb-0 print:max-w-none print:rounded-none print:border-0 print:p-0 print:shadow-none">
      <header className="mb-3 flex items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <PaperLogo className="h-7 w-auto" />
          <h2 className="border-l border-neutral-300 pl-4 text-base font-bold tracking-wide">DRIVER LOG</h2>
        </div>
        <p className="text-[12px] text-neutral-600">{longDate(sheet.date)}</p>
      </header>
      <div className="mb-3 grid grid-cols-3 gap-x-6 gap-y-2">
        <Field label="Provider">{orgName}</Field>
        <Field label="Pull out">
          {sheet.pullOut ? `${clock(sheet.pullOut.time)} · Odometer ${sheet.pullOut.odometer ?? "—"}` : "—"}
        </Field>
        <Field label="Vehicle (last 6 of VIN) / plate">
          {v ? `${v.vinTail ?? "—"} / ${v.plate ?? "—"}${v.name ? ` (${v.name})` : ""}` : "—"}
        </Field>
        <Field label="Driver (as on licence)">
          {sheet.driverName}
          {sheet.licenseNo ? ` · ${sheet.licenseNo}` : ""}
        </Field>
        <Field label="Pull in">
          {sheet.pullIn ? `${clock(sheet.pullIn.time)} · Odometer ${sheet.pullIn.odometer ?? "—"}` : "—"}
        </Field>
        <Field label="Run · date">
          {sheet.driverName} · {sheet.date}
        </Field>
      </div>
      <table className="w-full border-collapse text-[10.5px] leading-tight">
        <thead>
          <tr className="bg-neutral-100">
            {["Passenger", "Trip #", "Appt time", "Space", "Miles", "Pickup address", "Drop-off address", "Actual pickup", "Arrival", "Passenger signature", "Driver cost"].map((h) => (
              <th key={h} className="border border-neutral-400 px-1.5 py-1 text-left font-semibold">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sheet.legs.map((l) => (
            <tr key={`${l.tripId}-${l.kind}`} className="break-inside-avoid">
              <td className="border border-neutral-400 px-1.5 py-1">{l.passengerName}</td>
              <td className="border border-neutral-400 px-1.5 py-1 font-mono">{l.tripNumber}</td>
              <td className="border border-neutral-400 px-1.5 py-1 whitespace-nowrap">{legTime(l)}</td>
              <td className="border border-neutral-400 px-1.5 py-1">{l.spaceType?.toUpperCase() ?? "—"}</td>
              <td className="border border-neutral-400 px-1.5 py-1 text-right tabular-nums">{(l.milesCovered || l.miles).toFixed(2)}</td>
              <td className="border border-neutral-400 px-1.5 py-1">{l.from}</td>
              <td className="border border-neutral-400 px-1.5 py-1">{l.to}</td>
              <td className="border border-neutral-400 px-1.5 py-1 whitespace-nowrap">{l.noShow ? "No-show" : clock(l.actualPickup)}</td>
              <td className="border border-neutral-400 px-1.5 py-1 whitespace-nowrap">{l.noShow ? "—" : clock(l.actualDropoff)}</td>
              <td className="border border-neutral-400 px-1 py-0.5 text-center">
                {l.signatureImage ? (
                  // eslint-disable-next-line @next/next/no-img-element -- a data: URL printed as is
                  <img src={l.signatureImage} alt={`${l.passengerName} signature`} className="mx-auto h-9 max-w-[140px] object-contain" />
                ) : l.verifiedAt ? (
                  `E-verified ${clock(l.verifiedAt)}`
                ) : (
                  "—"
                )}
              </td>
              <td className="border border-neutral-400 px-1.5 py-1 text-right tabular-nums whitespace-nowrap">
                {l.cost == null ? (l.kind === "outbound" ? "Not computed" : "") : `${money(l.cost)}${l.costPaid ? "" : "*"}`}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-2 flex items-baseline justify-end gap-3 text-[12px]">
        {sheet.anyUnpaid ? <span className="text-neutral-500">* not yet paid</span> : null}
        <span className="font-semibold text-neutral-700">Total driver cost</span>
        <span className="text-sm font-bold tabular-nums">{money(sheet.totalCost)}</span>
      </div>
      <footer className="mt-4 grid grid-cols-2 items-end gap-6 text-[12px]">
        <p>
          <span className="text-neutral-500">Driver&apos;s name </span>
          <span className="font-semibold uppercase">
            {sheet.driverName}
            {sheet.licenseNo ? ` ${sheet.licenseNo}` : ""}
          </span>
          <span className="text-neutral-500"> · {sheet.date}</span>
        </p>
        <div className="flex items-end gap-3">
          <span className="text-neutral-500">Driver&apos;s signature</span>
          {sheet.driverSignature ? (
            // eslint-disable-next-line @next/next/no-img-element -- a data: URL printed as is
            <img src={sheet.driverSignature} alt={`${sheet.driverName} signature`} className="h-10 max-w-[200px] object-contain" />
          ) : (
            <span className="inline-block w-48 border-b border-neutral-500 text-[10px] text-neutral-400">No signature on file</span>
          )}
        </div>
      </footer>
    </section>
  )
}

export function DriverLogDocument({
  orgName,
  from,
  to,
  sheets,
  truncated,
  backHref,
  timeZone,
}: {
  orgName: string
  from: string
  to: string
  sheets: DriverLogSheet[]
  truncated: boolean
  backHref: string
  /** The org's IANA zone; every time on the sheets is shown in it. */
  timeZone: string
}) {
  const mounted = useMounted()
  return (
    <div className="min-h-screen bg-neutral-100 text-neutral-900 print:bg-white">
      <style>{`@page { size: letter landscape; margin: 8mm; }
@media print { .driver-log-sheet { break-after: page; } .driver-log-sheet:last-child { break-after: auto; } }`}</style>
      <div className="sticky top-0 z-10 mb-6 flex flex-wrap items-center justify-between gap-3 border-b border-neutral-200 bg-white/95 px-6 py-3 backdrop-blur print:hidden">
        <div className="flex items-center gap-3">
          <Button asChild variant="ghost" size="sm" className="text-neutral-700 hover:bg-neutral-100 hover:text-neutral-900">
            <Link href={backHref}>
              <ArrowLeft className="size-4" /> Reports
            </Link>
          </Button>
          <div>
            <h1 className="text-sm font-semibold">Driver logs · {formatRange(from, to)}</h1>
            <p className="text-xs text-neutral-500">
              {sheets.length} sheet{sheets.length === 1 ? "" : "s"} · one per driver per day · times in {timeZone.replace(/_/g, " ")}
            </p>
          </div>
        </div>
        <Button onClick={() => window.print()} disabled={!mounted || sheets.length === 0}>
          <Printer className="size-4" /> Print / save PDF
        </Button>
      </div>
      {truncated ? (
        <p className="mx-auto mb-4 max-w-[1100px] rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 print:hidden">
          This period has more trips than one log can hold; only the first ones are shown. Choose a shorter period or one driver.
        </p>
      ) : null}
      <div className="px-4 pb-10 print:p-0">
        {!mounted ? (
          <p className="text-center text-sm text-neutral-500">Preparing logs…</p>
        ) : sheets.length === 0 ? (
          <p className="text-center text-sm text-neutral-500">No trips with a driver in this period.</p>
        ) : (
          sheets.map((s) => <Sheet key={`${s.driverId}-${s.date}`} sheet={s} orgName={orgName} timeZone={timeZone} />)
        )}
      </div>
    </div>
  )
}
