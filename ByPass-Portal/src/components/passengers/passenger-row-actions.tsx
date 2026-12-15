"use client"

import { guarded } from "@/lib/client/guard-action"

import { useState, useTransition } from "react"
import { useAppRouter } from "@/hooks/use-app-router"
import { Loader2, MoreHorizontal, Pencil, UserCheck, UserX } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { PassengerEditDialog } from "@/components/passengers/passenger-edit-dialog"
import { getPassengerDetailAction, setPassengerActive } from "@/lib/actions/passengers"
import type { EditPassengerFormValues } from "@/lib/validations/passenger"

type EditValues = {
  defaultValues: EditPassengerFormValues
  email: string | null
  uuid: string
}

/** Loads a passenger's current details, then opens the edit dialog. */
function usePassengerEditor(passengerId: number) {
  const [loading, setLoading] = useState(false)
  const [open, setOpen] = useState(false)
  const [values, setValues] = useState<EditValues | null>(null)

  async function openEdit() {
    setLoading(true)
    const result = await getPassengerDetailAction(passengerId).catch(() => null)
    setLoading(false)
    const uuid = result?.detail.uuid
    if (!result || !uuid) {
      toast.error("Couldn't load this passenger. Try again.")
      return
    }
    const d = result.detail
    setValues({
      email: d.email,
      uuid,
      defaultValues: {
        firstName: d.firstName,
        lastName: d.lastName,
        mobile: d.mobile ?? "",
        clientCode: d.clientCode ?? "",
        comment: d.comment ?? "",
        dob: d.dob ?? "",
      },
    })
    setOpen(true)
  }

  const dialog = values ? (
    <PassengerEditDialog
      passengerId={passengerId}
      passengerUuid={values.uuid}
      email={values.email}
      defaultValues={values.defaultValues}
      open={open}
      onOpenChange={setOpen}
    />
  ) : null

  return { loading, openEdit, dialog }
}

function useTogglePassenger(passengerId: number, isActive: boolean) {
  const router = useAppRouter()
  const [pending, startTransition] = useTransition()
  function toggle() {
    startTransition(async () => {
      const result = await guarded(setPassengerActive)(passengerId, !isActive)
      if (!result.ok) {
        toast.error(result.error)
        return
      }
      toast.success(isActive ? "Passenger disabled" : "Passenger enabled")
      router.refresh()
    })
  }
  return { pending, toggle }
}

/** Edit and enable/disable buttons for the passenger profile page. */
export function PassengerProfileActions({ passengerId, isActive }: { passengerId: number; isActive: boolean }) {
  const editor = usePassengerEditor(passengerId)
  const { pending, toggle } = useTogglePassenger(passengerId, isActive)
  return (
    <>
      {isActive ? (
        <Button variant="outline" size="sm" onClick={() => void editor.openEdit()} disabled={editor.loading}>
          {editor.loading ? <Loader2 className="size-3.5 animate-spin" /> : <Pencil className="size-3.5" />}
          Edit
        </Button>
      ) : null}
      <Button
        variant="outline"
        size="sm"
        onClick={toggle}
        disabled={pending}
        className={isActive ? "text-destructive hover:text-destructive" : undefined}
      >
        {pending ? (
          <Loader2 className="size-3.5 animate-spin" />
        ) : isActive ? (
          <UserX className="size-3.5" />
        ) : (
          <UserCheck className="size-3.5" />
        )}
        {isActive ? "Disable" : "Enable"}
      </Button>
      {editor.dialog}
    </>
  )
}

export function PassengerRowMenu({
  passengerId,
  isActive,
}: {
  passengerId: number
  isActive: boolean
}) {
  const { loading, openEdit, dialog } = usePassengerEditor(passengerId)
  const { pending, toggle } = useTogglePassenger(passengerId, isActive)

  if (loading || pending) {
    return (
      <div className="flex items-center justify-center">
        <Loader2 className="text-muted-foreground size-4 animate-spin" />
      </div>
    )
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            className="text-muted-foreground hover:text-foreground rounded-full"
            aria-label="Passenger actions"
            onClick={(e) => e.stopPropagation()}
          >
            <MoreHorizontal className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-44">
          {isActive ? (
            <DropdownMenuItem onSelect={() => void openEdit()}>
              <Pencil className="size-4" />
              Edit details
            </DropdownMenuItem>
          ) : null}
          {isActive ? <DropdownMenuSeparator /> : null}
          <DropdownMenuItem
            variant={isActive ? "destructive" : "default"}
            onSelect={toggle}
          >
            {isActive ? (
              <>
                <UserX className="size-4" />
                Disable passenger
              </>
            ) : (
              <>
                <UserCheck className="size-4 text-success" />
                Enable passenger
              </>
            )}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {dialog}
    </>
  )
}
