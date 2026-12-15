"use client"

import { useTransition } from "react"
import {
  CheckCircle2,
  Copy,
  FileText,
  Loader2,
  MoreHorizontal,
  Pencil,
  PhoneCall,
  Undo2,
  UserPlus,
  UserX,
  XCircle,
} from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { activateWillCallAction, markNoShowAction, uncancelTripAction, updateTripStatus } from "@/lib/actions/trips"
import { isActiveTrip } from "@/lib/format/trip-display"
import { guardAction } from "@/lib/client/guard-action"
import { useTripDetailsOpener } from "@/components/trips/trip-details-scope"
import type { TripStatus } from "@/lib/supabase/database.types"

export function TripRowActions({
  tripId,
  status,
  apptCompleted,
  hasDriver,
  willCall = false,
}: {
  tripId: number
  status: TripStatus | null
  apptCompleted: boolean
  hasDriver: boolean
  /** The next leg has no pickup time yet (waiting for the passenger's call). */
  willCall?: boolean
}) {
  const [pending, startTransition] = useTransition()
  const openDetails = useTripDetailsOpener()

  function run(action: () => Promise<{ ok: true; message: string } | { ok: false; error: string }>) {
    startTransition(async () => {
      const result = await guardAction(action())
      if (!result.ok) toast.error(result.error)
      else toast.success(result.message)
    })
  }
  const nowMinutes = () => {
    const d = new Date()
    return d.getHours() * 60 + d.getMinutes()
  }

  function setStatus(next: TripStatus) {
    startTransition(async () => {
      const result = await guardAction(updateTripStatus(tripId, next))
      if (!result.ok) toast.error(result.error)
      else {
        toast.success(
          next === "completed" ? "Trip marked completed" : "Trip cancelled"
        )
      }
    })
  }

  if (pending) {
    return (
      <div className="flex items-center justify-center">
        <Loader2 className="text-muted-foreground size-4 animate-spin" />
      </div>
    )
  }

  if (status === "completed") {
    return (
      <div className="flex items-center justify-center">
        <Tooltip>
          <TooltipTrigger asChild>
            {openDetails ? (
              <button
                type="button"
                onClick={() => openDetails(tripId)}
                className="bg-success/12 text-success hover:bg-success/20 focus-visible:ring-ring inline-flex size-7 items-center justify-center rounded-full transition-colors focus-visible:ring-2 focus-visible:outline-none"
                aria-label="Completed: view trip report"
              >
                <CheckCircle2 className="size-3.5" />
              </button>
            ) : (
              <span className="inline-flex size-7 items-center justify-center rounded-full bg-success/12 text-success">
                <CheckCircle2 className="size-3.5" />
              </span>
            )}
          </TooltipTrigger>
          <TooltipContent>{openDetails ? "Completed · view trip report" : "Completed"}</TooltipContent>
        </Tooltip>
      </div>
    )
  }

  if (status === "cancelled") {
    return (
      <div className="flex items-center justify-center">
        <DropdownMenu>
          <Tooltip>
            <TooltipTrigger asChild>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className="bg-destructive/12 text-destructive inline-flex size-7 items-center justify-center rounded-full"
                  aria-label="Cancelled trip actions"
                >
                  <XCircle className="size-3.5" />
                </button>
              </DropdownMenuTrigger>
            </TooltipTrigger>
            <TooltipContent>Cancelled</TooltipContent>
          </Tooltip>
          <DropdownMenuContent align="start" className="w-48">
            {openDetails ? (
              <DropdownMenuItem onSelect={() => openDetails(tripId)}>
                <FileText className="size-4" />
                View details
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuItem onSelect={() => run(() => uncancelTripAction(tripId))}>
              <Undo2 className="size-4" />
              Bring trip back
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    )
  }

  if (isActiveTrip(status, apptCompleted)) {
    return (
      <div className="flex items-center justify-center gap-1">
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              onClick={() => setStatus("completed")}
              className="rounded-full text-success hover:bg-success/15 hover:text-success"
              aria-label="Mark complete"
            >
              <CheckCircle2 className="size-3.5" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Mark complete</TooltipContent>
        </Tooltip>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              className="text-muted-foreground rounded-full opacity-75 transition-opacity group-hover:opacity-100 hover:text-foreground"
              aria-label="Trip actions"
            >
              <MoreHorizontal className="size-3.5" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-52">
            {openDetails ? (
              <>
                {/* Opens the trip's details, where Edit trip changes addresses, times, funding and driver. */}
                <DropdownMenuItem onSelect={() => openDetails(tripId)}>
                  <Pencil className="size-4" />
                  View / edit trip
                </DropdownMenuItem>
                <DropdownMenuSeparator />
              </>
            ) : null}
            <DropdownMenuItem onSelect={() => setStatus("completed")}>
              <CheckCircle2 className="size-4 text-success" />
              Mark complete
            </DropdownMenuItem>
            {willCall ? (
              <DropdownMenuItem onSelect={() => run(() => activateWillCallAction(tripId, nowMinutes()))}>
                <PhoneCall className="size-4" />
                Activate will call
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuItem onSelect={() => run(() => markNoShowAction(tripId))}>
              <UserX className="size-4" />
              Passenger no-show
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              variant="destructive"
              onSelect={() => setStatus("cancelled")}
            >
              <XCircle className="size-4" />
              Cancel trip
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    )
  }

  return (
    <div className="flex items-center justify-center">
      {!hasDriver ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="inline-flex size-7 items-center justify-center rounded-full bg-warning/12 text-warning">
              <UserPlus className="size-3.5" />
            </span>
          </TooltipTrigger>
          <TooltipContent>Needs a driver</TooltipContent>
        </Tooltip>
      ) : (
        <span className="text-muted-foreground text-xs">—</span>
      )}
    </div>
  )
}

export function CopyAddressButton({
  address,
  label,
}: {
  address: string
  label: string
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          className="text-muted-foreground rounded-md opacity-40 transition-opacity group-hover:opacity-100 hover:opacity-100"
          onClick={() => {
            navigator.clipboard.writeText(address)
            toast.success("Address copied")
          }}
        >
          <Copy className="size-3" />
        </Button>
      </TooltipTrigger>
      <TooltipContent>Copy {label}</TooltipContent>
    </Tooltip>
  )
}
