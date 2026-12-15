"use client"

import { guarded } from "@/lib/client/guard-action"

import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { Info } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { saveOrgMetrics } from "@/lib/actions/org-metrics"
import {
  CURRENCIES,
  CURRENCY_INFO,
  DISTANCE_INFO,
  DISTANCE_UNITS,
  formatDistance,
  formatMoney,
  formatRate,
  type CurrencyCode,
  type DistanceUnit,
} from "@/lib/metrics/units"
import { cn } from "@/lib/utils"

// A sample trip for the preview: 12.5 miles at $2.00 per mile plus a $10 base.
const SAMPLE_MILES = 12.5
const SAMPLE_PER_MILE = 2
const SAMPLE_BASE = 10

/**
 * Settings → Metrics & currency: the org's distance unit and currency. Org admins can change
 * them; everyone else sees what is in use.
 */
export function MetricsForm({
  initial,
  canEdit,
  unitSupported,
}: {
  initial: { distanceUnit: DistanceUnit; currency: CurrencyCode }
  canEdit: boolean
  unitSupported: boolean
}) {
  const router = useRouter()
  const [unit, setUnit] = useState<DistanceUnit>(initial.distanceUnit)
  const [currency, setCurrency] = useState<CurrencyCode>(initial.currency)
  const [saving, startSaving] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const dirty = unit !== initial.distanceUnit || currency !== initial.currency
  const metrics = { distanceUnit: unit, currency }
  const sampleTotal = SAMPLE_BASE + SAMPLE_MILES * SAMPLE_PER_MILE

  return (
    <form
      className="grid gap-5"
      onSubmit={(e) => {
        e.preventDefault()
        setError(null)
        startSaving(async () => {
          const res = await guarded(saveOrgMetrics)({ distanceUnit: unit, currency })
          if (!res.ok) {
            setError(res.error)
            return
          }
          toast.success("Metrics and currency saved")
          router.refresh()
        })
      }}
    >
      <fieldset className="grid gap-2" disabled={!canEdit || saving}>
        <legend className="mb-2 text-sm font-semibold">Distance</legend>
        <div role="radiogroup" aria-label="Distance unit" className="grid grid-cols-2 gap-2">
          {DISTANCE_UNITS.map((u) => {
            const off = u === "km" && !unitSupported
            return (
              <button
                key={u}
                type="button"
                role="radio"
                aria-checked={unit === u}
                disabled={!canEdit || saving || off}
                onClick={() => setUnit(u)}
                className={cn(
                  "rounded-xl border p-3 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-60",
                  unit === u ? "border-primary bg-primary/5 ring-primary/30 ring-2" : "hover:bg-accent/50"
                )}
              >
                <span className="block text-sm font-semibold capitalize">{DISTANCE_INFO[u].plural}</span>
                <span className="text-muted-foreground block text-xs">
                  {u === "mile" ? "mi · rates per mile" : "km · rates per kilometre"}
                </span>
              </button>
            )
          })}
        </div>
        {!unitSupported ? (
          <p className="text-muted-foreground text-xs">
            Kilometres become available once the database update <code>20261215000100</code> is applied.
          </p>
        ) : null}
      </fieldset>

      <fieldset className="grid gap-2" disabled={!canEdit || saving}>
        <legend className="mb-2 text-sm font-semibold">Currency</legend>
        <div role="radiogroup" aria-label="Currency" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {CURRENCIES.map((c) => (
            <button
              key={c}
              type="button"
              role="radio"
              aria-checked={currency === c}
              disabled={!canEdit || saving}
              onClick={() => setCurrency(c)}
              className={cn(
                "rounded-xl border p-3 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-60",
                currency === c ? "border-primary bg-primary/5 ring-primary/30 ring-2" : "hover:bg-accent/50"
              )}
            >
              <span className="flex items-baseline gap-1.5">
                <span className="text-lg font-bold">{CURRENCY_INFO[c].symbol}</span>
                <span className="text-sm font-semibold">{c}</span>
              </span>
              <span className="text-muted-foreground block text-xs">{CURRENCY_INFO[c].name}</span>
            </button>
          ))}
        </div>
      </fieldset>

      <div className="bg-muted/50 grid gap-1.5 rounded-xl border p-3 text-sm" aria-live="polite">
        <p className="text-muted-foreground text-xs font-semibold tracking-wide uppercase">Preview</p>
        <p>
          Trip distance <strong className="tabular-nums">{formatDistance(SAMPLE_MILES, unit, 2)}</strong>
        </p>
        <p>
          Rate <strong className="tabular-nums">{formatRate(SAMPLE_PER_MILE, metrics)}</strong> + base{" "}
          <strong className="tabular-nums">{formatMoney(SAMPLE_BASE, currency)}</strong>
        </p>
        <p>
          Trip total <strong className="tabular-nums">{formatMoney(sampleTotal, currency)}</strong>
          <span className="text-muted-foreground"> — the same whichever unit you pick</span>
        </p>
      </div>

      <p className="text-muted-foreground flex items-start gap-2 text-xs">
        <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
        <span>
          Distances and rates are stored in miles and converted on screen (1 mi = 1.609344 km), so switching units never
          changes what anyone earns or is billed. Changing currency relabels amounts; it does not convert them at an
          exchange rate — re-check driver pay profiles and funding-source rates after switching.
        </span>
      </p>

      {error ? <p className="text-destructive text-sm" role="alert">{error}</p> : null}

      {canEdit ? (
        <div className="flex justify-end">
          <Button type="submit" disabled={!dirty || saving}>
            {saving ? "Saving…" : "Save metrics"}
          </Button>
        </div>
      ) : (
        <p className="text-muted-foreground text-xs">Only the organization owner can change these.</p>
      )}
    </form>
  )
}
