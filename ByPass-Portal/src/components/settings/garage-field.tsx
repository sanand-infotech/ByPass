"use client"

import { useState } from "react"
import { MapPin, Warehouse } from "lucide-react"

import { OlaAddressPicker } from "@/components/maps/ola-address-picker"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { parsePoint } from "@/lib/trips/suggestions"

/** Where the org's drivers start the day, picked on the map. */
export function GarageField({
  address,
  point,
  onChange,
  disabled,
}: {
  address: string | null
  point: string | null
  onChange: (garage: { address: string | null; point: string | null }) => void
  disabled?: boolean
}) {
  const [open, setOpen] = useState(false)
  return (
    <div className="bg-surface-sunken/70 flex flex-wrap items-center gap-3 rounded-xl border p-3">
      <Warehouse className="text-primary size-5 shrink-0" aria-hidden />
      <div className="min-w-0 flex-1 basis-56">
        <p className="text-sm font-medium">Garage</p>
        <p className="text-muted-foreground text-xs">
          {point ? address || point : "Not set. Drivers are planned from their last pull-out or last known location."}
        </p>
      </div>
      <div className="flex gap-2">
        <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)} disabled={disabled}>
          <MapPin className="size-3.5" /> {point ? "Change" : "Set garage"}
        </Button>
        {point ? (
          <Button type="button" variant="ghost" size="sm" onClick={() => onChange({ address: null, point: null })} disabled={disabled}>
            Remove
          </Button>
        ) : null}
      </div>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Set the garage</DialogTitle>
            <DialogDescription>Where your drivers start the day. Search for the address or click the spot.</DialogDescription>
          </DialogHeader>
          {open ? (
            <OlaAddressPicker
              initialAddress={address ?? ""}
              initialLocation={parsePoint(point)}
              onConfirm={(p) => {
                onChange({ address: p.formattedAddress.slice(0, 300), point: `${p.lat.toFixed(6)},${p.lon.toFixed(6)}` })
                setOpen(false)
              }}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  )
}
