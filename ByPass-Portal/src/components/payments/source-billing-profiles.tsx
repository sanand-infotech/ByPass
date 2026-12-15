"use client"

import { guarded } from "@/lib/client/guard-action"

import { useMemo, useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { Building2, Loader2, Pencil, Plus, Trash2 } from "lucide-react"
import { toast } from "sonner"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Textarea } from "@/components/ui/textarea"
import { deleteSourceBillingProfile, saveSourceBillingProfile } from "@/lib/actions/source-billing"
import { priceWithProfile, type SourceBillingProfile } from "@/lib/billing/source-profile"
import type { SourceBillingRow } from "@/lib/data/source-billing"
import {
  formatMoney,
  milesToUnit,
  perMileRateToUnit,
  unitRateToPerMile,
  unitToMiles,
  type CurrencyCode,
  type DistanceUnit,
} from "@/lib/metrics/units"

type Metrics = { distanceUnit: DistanceUnit; currency: CurrencyCode }

const UNIT_LABEL: Record<DistanceUnit, string> = { mile: "mile", km: "km" }

function num(s: string): number {
  const n = Number(s.replace(/[,\s$]/g, ""))
  return Number.isFinite(n) && n >= 0 ? n : 0
}

function str(n: number): string {
  return n ? String(Math.round(n * 10000) / 10000) : ""
}

/** One-line description of a profile's rates, in the org's unit and currency. */
function rateSummary(p: SourceBillingProfile, m: Metrics): string {
  const money = (v: number) => formatMoney(v, m.currency)
  const parts = [`${money(p.baseFare)} base`, `${money(perMileRateToUnit(p.perMileRate, m.distanceUnit))}/${UNIT_LABEL[m.distanceUnit]}`]
  if (p.includedMiles > 0) parts.push(`first ${str(milesToUnit(p.includedMiles, m.distanceUnit))} ${UNIT_LABEL[m.distanceUnit]} included`)
  if (p.minimumFare > 0) parts.push(`min ${money(p.minimumFare)}`)
  return parts.join(" · ")
}

export function SourceBillingProfiles({
  rows,
  ready,
  canEdit,
  metrics,
}: {
  rows: SourceBillingRow[]
  ready: boolean
  canEdit: boolean
  metrics: Metrics
}) {
  const [editing, setEditing] = useState<SourceBillingRow | null>(null)
  const withProfile = rows.filter((r) => r.profile).length

  return (
    <Card id="source-billing">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <span className="bg-primary/10 text-primary flex size-7 items-center justify-center rounded-lg">
            <Building2 className="size-3.5" aria-hidden />
          </span>
          Contractor source billing
        </CardTitle>
        <CardDescription>
          What you charge each contractor source (broker, facility, insurer). Every trip booked under a source with a
          profile is priced by it automatically, on its invoice, in Revenue &amp; Profit and on Home.
          {rows.length > 0 ? ` ${withProfile} of ${rows.length} sources have a profile.` : ""}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {!ready ? (
          <p className="bg-warning/10 border-warning/30 rounded-md border px-3 py-2 text-sm">
            Source billing profiles become available once the database update for them is applied. Until then trips are
            priced by their own rates or the source&apos;s rate card.
          </p>
        ) : rows.length === 0 ? (
          <p className="text-muted-foreground text-sm">Add a contractor source first (Admin → Contractor Sources).</p>
        ) : (
          <div className="overflow-x-auto rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Contractor source</TableHead>
                  <TableHead>Profile</TableHead>
                  <TableHead>Rates</TableHead>
                  <TableHead className="w-28" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((r) => (
                  <TableRow key={r.sourceId}>
                    <TableCell className="font-medium whitespace-nowrap">
                      {r.sourceName}
                      {!r.sourceActive ? <span className="text-muted-foreground block text-xs">Inactive source</span> : null}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      {r.profile ? (
                        <span className="flex items-center gap-2">
                          {r.profile.name}
                          {!r.profile.isActive ? <Badge variant="outline">Paused</Badge> : null}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">None, uses trip rates or rate card</span>
                      )}
                    </TableCell>
                    <TableCell className="text-muted-foreground min-w-56 text-sm">
                      {r.profile ? rateSummary(r.profile, metrics) : "—"}
                    </TableCell>
                    <TableCell className="text-right">
                      {canEdit ? (
                        <Button type="button" size="sm" variant={r.profile ? "ghost" : "outline"} onClick={() => setEditing(r)}>
                          {r.profile ? <Pencil className="size-4" /> : <Plus className="size-4" />}
                          {r.profile ? "Edit" : "Set up"}
                        </Button>
                      ) : null}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>
      {editing ? (
        <ProfileDialog key={editing.sourceId} row={editing} metrics={metrics} onClose={() => setEditing(null)} />
      ) : null}
    </Card>
  )
}

function ProfileDialog({ row, metrics, onClose }: { row: SourceBillingRow; metrics: Metrics; onClose: () => void }) {
  const router = useRouter()
  const p = row.profile
  const unit = UNIT_LABEL[metrics.distanceUnit]
  const [name, setName] = useState(p?.name ?? `${row.sourceName} rates`)
  const [isActive, setIsActive] = useState(p?.isActive ?? true)
  const [baseFare, setBaseFare] = useState(str(p?.baseFare ?? 0))
  const [perUnit, setPerUnit] = useState(str(perMileRateToUnit(p?.perMileRate ?? 0, metrics.distanceUnit)))
  const [included, setIncluded] = useState(str(milesToUnit(p?.includedMiles ?? 0, metrics.distanceUnit)))
  const [minimum, setMinimum] = useState(str(p?.minimumFare ?? 0))
  const [wheelchair, setWheelchair] = useState(str(p?.wheelchairSurcharge ?? 0))
  const [stretcher, setStretcher] = useState(str(p?.stretcherSurcharge ?? 0))
  const [extraPassenger, setExtraPassenger] = useState(str(p?.extraPassengerSurcharge ?? 0))
  const [override, setOverride] = useState(p?.overrideTripRates ?? true)
  const [notes, setNotes] = useState(p?.notes ?? "")
  const [pending, start] = useTransition()

  const draft: SourceBillingProfile = useMemo(
    () => ({
      id: p?.id ?? 0,
      fundingSourceId: row.sourceId,
      name,
      isActive: true,
      baseFare: num(baseFare),
      perMileRate: unitRateToPerMile(num(perUnit), metrics.distanceUnit),
      includedMiles: unitToMiles(num(included), metrics.distanceUnit),
      minimumFare: num(minimum),
      wheelchairSurcharge: num(wheelchair),
      stretcherSurcharge: num(stretcher),
      extraPassengerSurcharge: num(extraPassenger),
      overrideTripRates: true,
      notes: null,
    }),
    [p?.id, row.sourceId, name, baseFare, perUnit, included, minimum, wheelchair, stretcher, extraPassenger, metrics.distanceUnit]
  )

  // Worked examples so the owner can check the numbers before saving.
  const exampleMiles = metrics.distanceUnit === "km" ? unitToMiles(15, "km") : 10
  const exampleLabel = metrics.distanceUnit === "km" ? "15 km" : "10 miles"
  const examples = [
    { label: `One-way, ${exampleLabel}, ambulatory`, trip: { tripType: "one" as const, spaceType: "amb" } },
    { label: `One-way, ${exampleLabel}, wheelchair`, trip: { tripType: "one" as const, spaceType: "wch" } },
    { label: `Round trip, ${exampleLabel} each way`, trip: { tripType: "round" as const, spaceType: "amb" } },
  ].map((e) => {
    const price = priceWithProfile(
      {
        ...e.trip,
        mileage: { pickup: { miles: exampleMiles }, return: e.trip.tripType === "round" ? { miles: exampleMiles } : {} },
        perMile: null,
        fixed: null,
        billedAt: null,
      },
      draft
    )
    return { label: e.label, amount: price?.amount ?? 0 }
  })

  function save(e: React.FormEvent) {
    e.preventDefault()
    start(async () => {
      const res = await guarded(saveSourceBillingProfile)({
        fundingSourceId: row.sourceId,
        name,
        isActive,
        baseFare: draft.baseFare,
        perMileRate: draft.perMileRate,
        includedMiles: draft.includedMiles,
        minimumFare: draft.minimumFare,
        wheelchairSurcharge: draft.wheelchairSurcharge,
        stretcherSurcharge: draft.stretcherSurcharge,
        extraPassengerSurcharge: draft.extraPassengerSurcharge,
        overrideTripRates: override,
        notes,
      })
      if (!res.ok) {
        toast.error(res.error)
        return
      }
      toast.success(`Billing profile saved for ${row.sourceName}`)
      onClose()
      router.refresh()
    })
  }

  function remove() {
    start(async () => {
      const res = await guarded(deleteSourceBillingProfile)(row.sourceId)
      if (!res.ok) {
        toast.error(res.error)
        return
      }
      toast.success("Billing profile removed")
      onClose()
      router.refresh()
    })
  }

  const field = (id: string, label: string, value: string, set: (v: string) => void, hint?: string) => (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} inputMode="decimal" placeholder="0.00" value={value} onChange={(e) => set(e.target.value)} disabled={pending} />
      {hint ? <p className="text-muted-foreground text-xs">{hint}</p> : null}
    </div>
  )

  return (
    <Dialog open onOpenChange={(open) => (!open ? onClose() : null)}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Billing profile · {row.sourceName}</DialogTitle>
          <DialogDescription>
            Charged per leg; a round trip is two legs. Billed trips keep the amount they were invoiced at.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={save} className="grid gap-4">
          <div className="grid gap-4 sm:grid-cols-[1fr_auto] sm:items-end">
            <div className="grid gap-1.5">
              <Label htmlFor="sbp-name">Profile name</Label>
              <Input id="sbp-name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={120} disabled={pending} />
            </div>
            <label className="flex items-center gap-2 pb-2 text-sm">
              <Switch checked={isActive} onCheckedChange={setIsActive} disabled={pending} />
              Active
            </label>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            {field("sbp-base", "Base fare per leg", baseFare, setBaseFare)}
            {field("sbp-rate", `Rate per ${unit}`, perUnit, setPerUnit)}
            {field("sbp-included", `Included ${unit === "mile" ? "miles" : "km"}`, included, setIncluded, `Distance covered by the base fare.`)}
            {field("sbp-min", "Minimum per leg", minimum, setMinimum)}
            {field("sbp-wch", "Wheelchair surcharge", wheelchair, setWheelchair, "Per leg.")}
            {field("sbp-str", "Stretcher surcharge", stretcher, setStretcher, "Per leg.")}
            {field("sbp-extra", "Each extra passenger", extraPassenger, setExtraPassenger, "Per leg.")}
          </div>

          <label className="flex items-start gap-3 rounded-lg border px-3 py-2.5 text-sm">
            <Switch checked={override} onCheckedChange={setOverride} disabled={pending} className="mt-0.5" />
            <span>
              <span className="font-medium">Use this profile even when a trip has its own rates</span>
              <span className="text-muted-foreground block text-xs">
                Off: a rate typed on a trip wins, and the profile prices only trips without one.
              </span>
            </span>
          </label>

          <div className="grid gap-1.5">
            <Label htmlFor="sbp-notes">Notes</Label>
            <Textarea id="sbp-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} disabled={pending} />
          </div>

          <div className="bg-muted/50 rounded-lg border p-3">
            <p className="text-muted-foreground mb-2 text-xs font-semibold tracking-wide uppercase">Examples</p>
            <dl className="grid gap-1 text-sm">
              {examples.map((e) => (
                <div key={e.label} className="flex justify-between gap-3">
                  <dt className="text-muted-foreground">{e.label}</dt>
                  <dd className="font-medium tabular-nums">{formatMoney(e.amount, metrics.currency)}</dd>
                </div>
              ))}
            </dl>
          </div>

          <DialogFooter className="gap-2 sm:justify-between">
            {p ? (
              <Button type="button" variant="ghost" className="text-destructive" onClick={remove} disabled={pending}>
                <Trash2 className="size-4" />
                Remove profile
              </Button>
            ) : (
              <span />
            )}
            <Button type="submit" disabled={pending}>
              {pending ? <Loader2 className="size-4 animate-spin" /> : null}
              Save profile
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
