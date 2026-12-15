"use client"

import { guarded } from "@/lib/client/guard-action"

import { useState, useTransition } from "react"
import { useAppRouter } from "@/hooks/use-app-router"
import { CheckCircle2, Loader2, MoreHorizontal, UserPlus, XCircle } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { cancelDeclinedTrip, resolveDeclinedTripWithDriver } from "@/lib/actions/declined-trips"
import type { DriverOption } from "@/lib/data/trips"

export function DeclinedTripActions({
  declinedTripRowId,
  tripId,
  isResolved,
  drivers,
}: {
  declinedTripRowId: number
  tripId: number
  isResolved: boolean
  drivers: DriverOption[]
}) {
  const router = useAppRouter()
  const [assignOpen, setAssignOpen] = useState(false)
  const [pending, startTransition] = useTransition()

  function assign(driverId: number) {
    setAssignOpen(false)
    startTransition(async () => {
      const result = await guarded(resolveDeclinedTripWithDriver)(declinedTripRowId, tripId, driverId)
      if (!result.ok) toast.error(result.error)
      else router.refresh()
    })
  }

  function cancel() {
    startTransition(async () => {
      const result = await guarded(cancelDeclinedTrip)(declinedTripRowId, tripId)
      if (!result.ok) toast.error(result.error)
      else router.refresh()
    })
  }

  if (isResolved) {
    return (
      <div className="flex justify-center">
        <CheckCircle2 className="size-4 text-success" />
      </div>
    )
  }

  if (pending) {
    return (
      <div className="flex justify-center">
        <Loader2 className="text-muted-foreground size-4 animate-spin" />
      </div>
    )
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" className="size-7">
            <MoreHorizontal className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <DropdownMenuItem onSelect={() => setAssignOpen(true)}>
            <UserPlus className="size-4" />
            Assign a Driver
          </DropdownMenuItem>
          <DropdownMenuItem variant="destructive" onSelect={cancel}>
            <XCircle className="size-4" />
            Cancel Trip
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={assignOpen} onOpenChange={setAssignOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Assign a Driver</DialogTitle>
          </DialogHeader>
          <Command>
            <CommandInput placeholder="Search drivers…" />
            <CommandList>
              <CommandEmpty>No drivers found.</CommandEmpty>
              <CommandGroup>
                {drivers.map((d) => (
                  <CommandItem key={d.id} value={d.name} onSelect={() => assign(d.id)}>
                    <span className="flex-1 truncate">{d.name}</span>
                    {d.onBreak ? (
                      <span className="text-muted-foreground text-xs">On break</span>
                    ) : null}
                  </CommandItem>
                ))}
              </CommandGroup>
            </CommandList>
          </Command>
        </DialogContent>
      </Dialog>
    </>
  )
}
