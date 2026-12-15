"use client"

import { guarded } from "@/lib/client/guard-action"

import { useState } from "react"
import { useAppRouter } from "@/hooks/use-app-router"
import { Loader2 } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { upsertFundingSource } from "@/lib/actions/funding-sources"
import type { FundingSourceItem } from "@/lib/data/funding-sources"

import { CURRENCY_INFO, DISTANCE_INFO, rateForInput, unitRateToPerMile, type OrgMetrics } from "@/lib/metrics/units"

export function FundingSourceDialog({
  source,
  trigger,
  metrics = { distanceUnit: "km", currency: "INR" },
}: {
  source?: FundingSourceItem
  trigger: React.ReactNode
  /** The org's unit and currency: the per-distance rate is entered in this unit (stored per mile). */
  metrics?: OrgMetrics
}) {
  const unit = metrics.distanceUnit
  const symbol = CURRENCY_INFO[metrics.currency].symbol
  const router = useAppRouter()
  const [open, setOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [name, setName] = useState(source?.name ?? "")
  const [orgName, setOrgName] = useState(source?.orgName ?? "")
  const [contactPerson, setContactPerson] = useState(source?.contactPerson ?? "")
  const [contactNumber, setContactNumber] = useState(source?.contactNumber ?? "")
  const [email, setEmail] = useState(source?.email ?? "")
  const [comment, setComment] = useState(source?.comment ?? "")
  const [isActive, setIsActive] = useState(source?.isActive ?? true)
  const rateText = (n: number | null | undefined) => (n == null ? "" : String(n))
  const [requiresAuth, setRequiresAuth] = useState(source?.requiresAuthorization ?? false)
  const [baseRate, setBaseRate] = useState(rateText(source?.baseRate))
  // Shown and entered per the org's unit; converted back to per mile on save.
  const [perMileRate, setPerMileRate] = useState(rateForInput(source?.perMileRate, unit))
  const [copay, setCopay] = useState(rateText(source?.copay))
  const [lockAfterBilled, setLockAfterBilled] = useState(source?.lockChargesAfterBilled ?? false)
  const [payerId, setPayerId] = useState(source?.payerId ?? "")
  const [error, setError] = useState<string | null>(null)

  function resetFields() {
    setName(source?.name ?? "")
    setOrgName(source?.orgName ?? "")
    setContactPerson(source?.contactPerson ?? "")
    setContactNumber(source?.contactNumber ?? "")
    setEmail(source?.email ?? "")
    setComment(source?.comment ?? "")
    setIsActive(source?.isActive ?? true)
    setRequiresAuth(source?.requiresAuthorization ?? false)
    setBaseRate(rateText(source?.baseRate))
    setPerMileRate(rateForInput(source?.perMileRate, unit))
    setCopay(rateText(source?.copay))
    setLockAfterBilled(source?.lockChargesAfterBilled ?? false)
    setPayerId(source?.payerId ?? "")
    setError(null)
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    setError(null)
    const res = await guarded(upsertFundingSource)(source?.id ?? null, {
      name,
      orgName,
      contactPerson,
      contactNumber,
      email,
      comment,
      isActive,
      requiresAuthorization: requiresAuth,
      baseRate: baseRate.trim() === "" ? null : Number(baseRate),
      perMileRate:
        perMileRate.trim() === ""
          ? null
          : Math.round(unitRateToPerMile(Number(perMileRate), unit) * 10_000) / 10_000,
      copay: copay.trim() === "" ? null : Number(copay),
      lockChargesAfterBilled: lockAfterBilled,
      payerId,
    })
    setSaving(false)
    if (!res.ok) {
      setError(res.error)
      return
    }
    toast.success(source ? "Contractor source updated" : "Contractor source added")
    setOpen(false)
    router.refresh()
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (next) resetFields()
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {source ? "Edit Contractor Source" : "Add Contractor Source"}
          </DialogTitle>
          <DialogDescription>
            Configure payer / broker details used on trips and reports.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={onSubmit} className="grid gap-4">
          <div className="grid gap-1.5">
            <Label htmlFor="fs-name">Name *</Label>
            <Input
              id="fs-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. ModivCare / MTM"
              required
              disabled={saving}
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor="fs-org">Organization Name</Label>
              <Input
                id="fs-org"
                value={orgName}
                onChange={(e) => setOrgName(e.target.value)}
                disabled={saving}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="fs-contact">Contact Person</Label>
              <Input
                id="fs-contact"
                value={contactPerson}
                onChange={(e) => setContactPerson(e.target.value)}
                disabled={saving}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor="fs-phone">Contact Number</Label>
              <Input
                id="fs-phone"
                value={contactNumber}
                onChange={(e) => setContactNumber(e.target.value)}
                disabled={saving}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="fs-email">Email</Label>
              <Input
                id="fs-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={saving}
              />
            </div>
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="fs-comment">Comment</Label>
            <Textarea
              id="fs-comment"
              rows={2}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              disabled={saving}
            />
          </div>

          <fieldset className="grid gap-3 rounded-lg border p-3" disabled={saving}>
            <legend className="px-1 text-sm font-medium">Billing rules</legend>
            {source && !source.rulesEnabled ? (
              <p className="text-muted-foreground text-xs">Billing rules aren&apos;t enabled in this database yet; only the details above are saved.</p>
            ) : null}
            <div className="grid grid-cols-3 gap-3">
              {(
                [
                  ["fs-base", `Base rate (${symbol})`, baseRate, setBaseRate],
                  ["fs-mile", `Per ${DISTANCE_INFO[unit].short} (${symbol})`, perMileRate, setPerMileRate],
                  ["fs-copay", `Co-pay (${symbol})`, copay, setCopay],
                ] as const
              ).map(([id, label, value, set]) => (
                <div key={id} className="grid gap-1.5">
                  <Label htmlFor={id}>{label}</Label>
                  <Input id={id} type="number" min={0} step="any" inputMode="decimal" value={value} onChange={(e) => set(e.target.value)} placeholder="—" />
                </div>
              ))}
            </div>
            <p className="text-muted-foreground -mt-1 text-xs">
              What this source pays per trip: base + rate × billable {DISTANCE_INFO[unit].plural}. Used when a trip has no rates of its
              own, and as the revenue that revenue-share driver pay is a percent of. Leave empty to use the
              organization&apos;s default rates.
            </p>
            <label className="flex items-start justify-between gap-3">
              <span>
                <span className="block text-sm">Authorization required</span>
                <span className="text-muted-foreground block text-xs">A trip can&apos;t be booked for this source without an authorization number.</span>
              </span>
              <Switch checked={requiresAuth} onCheckedChange={setRequiresAuth} />
            </label>
            <label className="flex items-start justify-between gap-3">
              <span>
                <span className="block text-sm">Lock charges after billing</span>
                <span className="text-muted-foreground block text-xs">Once a trip is marked billed, its charges and funding source can&apos;t change.</span>
              </span>
              <Switch checked={lockAfterBilled} onCheckedChange={setLockAfterBilled} />
            </label>
            {!source || source.payerIdEnabled ? (
              <div className="grid gap-1.5">
                <Label htmlFor="fs-payer">EDI payer ID</Label>
                <Input id="fs-payer" value={payerId} onChange={(e) => setPayerId(e.target.value)} placeholder="From the payer or clearinghouse" />
                <p className="text-muted-foreground text-xs">Used on 837P claim files exported from this source&apos;s invoice.</p>
              </div>
            ) : null}
          </fieldset>

          {source ? (
            <div className="flex items-center justify-between rounded-lg border p-3">
              <div>
                <p className="text-sm font-medium">Active</p>
                <p className="text-muted-foreground text-xs">
                  Inactive sources stay on historical trips.
                </p>
              </div>
              <Switch
                checked={isActive}
                onCheckedChange={setIsActive}
                disabled={saving}
              />
            </div>
          ) : null}

          {error ? (
            <p className="bg-destructive/10 text-destructive rounded-md px-3 py-2 text-sm">
              {error}
            </p>
          ) : null}

          <DialogFooter>
            <Button type="submit" disabled={saving}>
              {saving ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  Saving…
                </>
              ) : source ? (
                "Save Changes"
              ) : (
                "Add Source"
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
