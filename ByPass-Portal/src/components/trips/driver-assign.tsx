"use client"

import { useState, useTransition } from "react"
import { ChevronDown, Loader2, TriangleAlert } from "lucide-react"
import { toast } from "sonner"

import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { assignDriverToTrip } from "@/lib/actions/trips"
import { guardAction } from "@/lib/client/guard-action"
import type { DriverOption } from "@/lib/data/trips"
import { cn } from "@/lib/utils"

export function DriverAssign({
  tripId,
  driverId,
  driverName,
  drivers,
  canEdit,
}: {
  tripId: number
  driverId: number | null
  driverName: string | null
  drivers: DriverOption[]
  canEdit: boolean
}) {
  const [open, setOpen] = useState(false)
  const [pending, startTransition] = useTransition()

  const label = driverName ?? "Assign driver"

  function assign(id: number) {
    setOpen(false)
    startTransition(async () => {
      const result = await guardAction(assignDriverToTrip(tripId, id))
      if (!result.ok) toast.error(result.error)
      else toast.success(result.notified ? "Driver assigned and notified" : "Driver assigned")
    })
  }

  if (!canEdit) {
    return (
      <span className={cn("text-sm", !driverName && "text-destructive")}>{label}</span>
    )
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={pending}
          className={cn(
            "flex w-full items-center justify-between gap-1 rounded-md px-1.5 py-1 text-left text-sm transition-colors",
            "hover:bg-accent",
            !driverName && "text-destructive"
          )}
        >
          <span className="truncate">{label}</span>
          {pending ? (
            <Loader2 className="size-3.5 shrink-0 animate-spin" />
          ) : !driverName ? (
            <TriangleAlert className="size-3.5 shrink-0" />
          ) : (
            <ChevronDown className="size-3.5 shrink-0 opacity-50" />
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-64 p-0" align="start">
        <Command>
          <CommandInput placeholder="Search drivers…" />
          <CommandList>
            <CommandEmpty>No drivers found.</CommandEmpty>
            <CommandGroup>
              {drivers.map((d) => (
                <CommandItem
                  key={d.id}
                  value={d.name}
                  onSelect={() => assign(d.id)}
                  className={cn(d.id === driverId && "font-medium")}
                >
                  <span className="flex-1 truncate">{d.name}</span>
                  {d.onBreak ? (
                    <span className="text-muted-foreground text-xs">On break</span>
                  ) : null}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
