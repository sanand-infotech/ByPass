"use client"

import { guarded } from "@/lib/client/guard-action"

import { useState, useTransition } from "react"
import { useAppRouter } from "@/hooks/use-app-router"
import { Loader2, Pencil } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { updatePassengerTripDefaults, type PassengerTripDefaultsValues } from "@/lib/actions/passengers"
import type { PassengerTripDefaults } from "@/lib/data/passenger-defaults"

const NONE = "__none__"
const SPACE: { value: NonNullable<PassengerTripDefaultsValues["spaceType"]>; label: string }[] = [
  { value: "amb", label: "Ambulatory" },
  { value: "wch", label: "Wheelchair" },
  { value: "str", label: "Stretcher" },
  { value: "brk", label: "Broker" },
]

function Choice({
  id,
  label,
  value,
  onChange,
  items,
  none,
}: {
  id: string
  label: string
  value: string | null
  onChange: (v: string | null) => void
  items: { value: string; label: string }[]
  none: string
}) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Select value={value ?? NONE} onValueChange={(v) => onChange(v === NONE ? null : v)}>
        <SelectTrigger id={id} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={NONE}>{none}</SelectItem>
          {items.map((i) => (
            <SelectItem key={i.value} value={i.value}>
              {i.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}

/** Edit what new trips for a passenger start with. */
export function TripDefaultsDialog({
  passengerId,
  initial,
  fundingSources,
  drivers,
}: {
  passengerId: number
  initial: PassengerTripDefaults
  fundingSources: { id: number; name: string }[]
  drivers: { id: number; name: string }[]
}) {
  const router = useAppRouter()
  const [open, setOpen] = useState(false)
  const [saving, startSaving] = useTransition()
  const blank = (): PassengerTripDefaultsValues => ({
    spaceType: initial.spaceType,
    fundingSourceId: initial.fundingSourceId,
    preferredDriverId: initial.preferredDriverId,
    homePhone: initial.homePhone ?? "",
    language: initial.language ?? "",
  })
  const [v, setV] = useState<PassengerTripDefaultsValues>(blank)
  const [error, setError] = useState<string | null>(null)

  function save() {
    setError(null)
    startSaving(async () => {
      const r = await guarded(updatePassengerTripDefaults)(passengerId, v)
      if (!r.ok) return setError(r.error)
      toast.success("Trip defaults saved")
      setOpen(false)
      router.refresh()
    })
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (next) {
          setV(blank())
          setError(null)
        }
      }}
    >
      <DialogTrigger asChild>
        <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" aria-label="Edit trip defaults">
          <Pencil className="size-3" /> Edit
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Trip defaults</DialogTitle>
          <DialogDescription>New trips for this passenger start with these. Dispatchers can still change them per trip.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <Choice id="td-space" label="Space type" value={v.spaceType} none="No default" items={SPACE} onChange={(x) => setV((p) => ({ ...p, spaceType: x as PassengerTripDefaultsValues["spaceType"] }))} />
          <Choice
            id="td-funding"
            label="Funding source"
            value={v.fundingSourceId ? String(v.fundingSourceId) : null}
            none="No default"
            items={fundingSources.map((f) => ({ value: String(f.id), label: f.name }))}
            onChange={(x) => setV((p) => ({ ...p, fundingSourceId: x ? Number(x) : null }))}
          />
          <Choice
            id="td-driver"
            label="Preferred driver"
            value={v.preferredDriverId ? String(v.preferredDriverId) : null}
            none="No preference"
            items={drivers.map((d) => ({ value: String(d.id), label: d.name }))}
            onChange={(x) => setV((p) => ({ ...p, preferredDriverId: x ? Number(x) : null }))}
          />
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="td-home">Home phone</Label>
              <Input id="td-home" type="tel" value={v.homePhone} onChange={(e) => setV((p) => ({ ...p, homePhone: e.target.value }))} placeholder="Optional" />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="td-lang">Language</Label>
              <Input id="td-lang" value={v.language} onChange={(e) => setV((p) => ({ ...p, language: e.target.value }))} placeholder="e.g. Spanish" />
            </div>
          </div>
          {error ? (
            <p role="alert" className="bg-destructive/10 text-destructive rounded-md px-3 py-2 text-sm">
              {error}
            </p>
          ) : null}
        </div>
        <DialogFooter>
          <Button type="button" onClick={save} disabled={saving}>
            {saving ? <Loader2 className="size-4 animate-spin" /> : null}
            Save defaults
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
