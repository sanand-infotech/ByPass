"use client"

import { guarded } from "@/lib/client/guard-action"

import { useState, useTransition } from "react"
import { useAppRouter } from "@/hooks/use-app-router"
import { Check, Loader2, Truck, UserRound, UserX } from "lucide-react"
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
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { assignVehicleDriver } from "@/lib/actions/vehicles"
import { cn } from "@/lib/utils"

type Option = {
  id: number
  label: string
  hint?: string | null
  /** Shown as a warning: what assigning this one will change. */
  note?: string | null
  disabled?: boolean
}

function PickDialog({
  title,
  description,
  placeholder,
  empty,
  options,
  selectedId,
  trigger,
  confirmLabel,
  onConfirm,
}: {
  title: string
  description: string
  placeholder: string
  empty: string
  options: Option[]
  selectedId: number | null
  trigger: React.ReactNode
  confirmLabel: string
  onConfirm: (id: number) => Promise<boolean>
}) {
  const [open, setOpen] = useState(false)
  const [choice, setChoice] = useState<number | null>(selectedId)
  const [pending, startTransition] = useTransition()
  const chosen = options.find((o) => o.id === choice)

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (next) setChoice(selectedId)
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="gap-4 sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <Command className="rounded-xl border">
          <CommandInput placeholder={placeholder} />
          <CommandList className="max-h-72">
            <CommandEmpty>{empty}</CommandEmpty>
            <CommandGroup>
              {options.map((o) => (
                <CommandItem
                  key={o.id}
                  value={`${o.label} ${o.hint ?? ""} ${o.id}`}
                  disabled={o.disabled}
                  onSelect={() => setChoice(o.id)}
                  className="items-start gap-2"
                >
                  <Check className={cn("mt-0.5 size-4 shrink-0", choice === o.id ? "opacity-100" : "opacity-0")} />
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{o.label}</span>
                    {o.hint ? <span className="text-muted-foreground block truncate text-xs">{o.hint}</span> : null}
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
        {chosen?.note && chosen.id !== selectedId ? (
          <p className="border-warning/30 bg-warning/10 rounded-lg border px-3 py-2 text-xs">{chosen.note}</p>
        ) : null}
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button
            disabled={!choice || choice === selectedId || pending}
            onClick={() =>
              startTransition(async () => {
                if (choice && (await onConfirm(choice))) setOpen(false)
              })
            }
          >
            {pending ? <Loader2 className="size-4 animate-spin" /> : null}
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function useAssign() {
  const router = useAppRouter()
  return async (vehicleId: number, driverId: number | null, success: string) => {
    const res = await guarded(assignVehicleDriver)(vehicleId, driverId)
    if (!res.ok) {
      toast.error(res.error)
      return false
    }
    toast.success(success)
    router.refresh()
    return true
  }
}

/** On a vehicle: choose (or change) the driver it is with. */
export function AssignDriverButton({
  vehicleId,
  vehicleLabel,
  currentDriverId,
  drivers,
  size = "sm",
}: {
  vehicleId: number
  vehicleLabel: string
  currentDriverId: number | null
  drivers: Array<{ id: number; name: string; onBreak?: boolean }>
  size?: "sm" | "xs"
}) {
  const assign = useAssign()
  return (
    <PickDialog
      title={currentDriverId ? "Change driver" : "Assign a driver"}
      description={`Who drives ${vehicleLabel}? Only active drivers are listed.`}
      placeholder="Search drivers…"
      empty="No active drivers match."
      options={drivers.map((d) => ({ id: d.id, label: d.name, hint: d.onBreak ? "On break" : null }))}
      selectedId={currentDriverId}
      confirmLabel={currentDriverId ? "Change driver" : "Assign driver"}
      onConfirm={(id) =>
        assign(vehicleId, id, `${vehicleLabel} assigned to ${drivers.find((d) => d.id === id)?.name ?? "the driver"}`)
      }
      trigger={
        <Button variant="outline" size={size}>
          <UserRound className="size-3.5" />
          {currentDriverId ? "Change driver" : "Assign driver"}
        </Button>
      }
    />
  )
}

export type VehicleChoice = {
  id: number
  label: string
  plate: string | null
  driverId: number | null
  driverName: string | null
  inActive: boolean
}

/** On a driver: add one of the fleet's vehicles to them. */
export function AssignVehicleButton({
  driverId,
  driverName,
  vehicles,
}: {
  driverId: number
  driverName: string
  vehicles: VehicleChoice[]
}) {
  const assign = useAssign()
  const options: Option[] = vehicles
    .filter((v) => v.driverId !== driverId)
    .sort((a, b) => Number(a.inActive) - Number(b.inActive) || Number(a.driverId != null) - Number(b.driverId != null))
    .map((v) => ({
      id: v.id,
      label: v.label,
      hint: [v.plate, v.inActive ? "Inactive" : v.driverName ? `With ${v.driverName}` : "No driver"].filter(Boolean).join(" · "),
      note: v.driverName ? `${v.label} is with ${v.driverName} now. Assigning it moves it to ${driverName}.` : null,
      disabled: v.inActive,
    }))
  return (
    <PickDialog
      title="Assign a vehicle"
      description={`Add a vehicle to ${driverName}. A driver can have more than one.`}
      placeholder="Search name or plate…"
      empty="No vehicles match."
      options={options}
      selectedId={null}
      confirmLabel="Assign vehicle"
      onConfirm={(id) => assign(id, driverId, `${vehicles.find((v) => v.id === id)?.label ?? "Vehicle"} assigned to ${driverName}`)}
      trigger={
        <Button variant="outline" size="sm">
          <Truck className="size-3.5" /> Assign vehicle
        </Button>
      }
    />
  )
}

/** Takes a vehicle off its driver. */
export function UnassignVehicleButton({ vehicleId, label, from }: { vehicleId: number; label: string; from: string }) {
  const assign = useAssign()
  const [pending, startTransition] = useTransition()
  return (
    <Button
      variant="ghost"
      size="xs"
      className="text-muted-foreground hover:text-destructive"
      disabled={pending}
      aria-label={`Remove ${label} from ${from}`}
      onClick={() => startTransition(async () => void (await assign(vehicleId, null, `${label} removed from ${from}`)))}
    >
      {pending ? <Loader2 className="size-3.5 animate-spin" /> : <UserX className="size-3.5" />}
      Remove
    </Button>
  )
}
