"use client"

import { useSearchParams } from "next/navigation"
import { useAppRouter } from "@/hooks/use-app-router"

import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { DateRangeFilter } from "@/components/shared/date-range-filter"
import type { DriverOption } from "@/lib/data/trips"
import type { RangePreset } from "@/lib/dates/range"

const NONE = "__none__"

export function DeclinedTripsFilters({
  startDate,
  endDate,
  preset,
  unresolvedOnly,
  cancelledByDriverId,
  acceptedByDriverId,
  drivers,
}: {
  startDate: string
  endDate: string
  preset: RangePreset
  unresolvedOnly: boolean
  cancelledByDriverId?: number
  acceptedByDriverId?: number
  drivers: DriverOption[]
}) {
  const router = useAppRouter()
  const searchParams = useSearchParams()

  // Keeps the chosen period (preset or custom dates) and resets paging.
  function update(overrides: Record<string, string | undefined>) {
    const params = new URLSearchParams(searchParams.toString())
    params.delete("page")
    for (const [k, v] of Object.entries(overrides)) {
      if (v === undefined) params.delete(k)
      else params.set(k, v)
    }
    router.push(`/declined-trips?${params.toString()}`)
  }

  return (
      <div className="bg-card flex flex-wrap items-end gap-3 rounded-xl border p-3.5 shadow-xs">
        <div className="grid gap-1.5">
          <Label className="text-xs font-semibold">Period</Label>
          <DateRangeFilter from={startDate} to={endDate} preset={preset} />
        </div>

        <div className="grid gap-1.5">
          <Label className="text-xs font-semibold">Cancelled By</Label>
          <Select
            value={cancelledByDriverId ? String(cancelledByDriverId) : NONE}
            onValueChange={(v) => update({ cancelledBy: v === NONE ? undefined : v })}
          >
              <SelectTrigger className="w-44">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>Any driver</SelectItem>
                {drivers.map((d) => (
                  <SelectItem key={d.id} value={String(d.id)}>
                    {d.name}
                  </SelectItem>
                ))}
              </SelectContent>
          </Select>
        </div>

        <div className="grid gap-1.5">
          <Label className="text-xs font-semibold">Accepted By</Label>
          <Select
            value={acceptedByDriverId ? String(acceptedByDriverId) : NONE}
            onValueChange={(v) => update({ acceptedBy: v === NONE ? undefined : v })}
          >
              <SelectTrigger className="w-44">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>Any driver</SelectItem>
                {drivers.map((d) => (
                  <SelectItem key={d.id} value={String(d.id)}>
                    {d.name}
                  </SelectItem>
                ))}
              </SelectContent>
          </Select>
        </div>

          <div className="flex h-9 items-center gap-2">
            <Switch
              id="unresolved"
              checked={unresolvedOnly}
              onCheckedChange={(checked) => update({ unresolved: checked ? "1" : undefined })}
            />
            <Label htmlFor="unresolved" className="text-sm">
              Unresolved only
            </Label>
          </div>

          <Button
            variant="ghost"
            onClick={() => router.push("/declined-trips")}
          >
            Clear
          </Button>
        </div>
        )
}
