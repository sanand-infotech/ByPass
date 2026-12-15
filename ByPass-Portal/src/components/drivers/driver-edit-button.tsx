"use client"

import { toast } from "sonner"

import { useState } from "react"
import { Loader2, Pencil } from "lucide-react"

import { DriverEditDialog } from "@/components/drivers/driver-edit-dialog"
import { getDriverDetailAction } from "@/lib/actions/drivers"
import type { EditDriverFormValues } from "@/lib/validations/driver"

export function DriverEditButton({ driverId }: { driverId: number }) {
  const [loading, setLoading] = useState(false)
  const [open, setOpen] = useState(false)
  const [values, setValues] = useState<{
    defaultValues: EditDriverFormValues
    email: string | null
    uuid: string
  } | null>(null)

  async function handleClick() {
    setLoading(true)
    // A failed or empty load must not leave the Edit button disabled, and must say so.
    const result = await getDriverDetailAction(driverId).catch(() => null)
    setLoading(false)
    const uuid = result?.detail.uuid
    if (!result || !uuid) {
      toast.error("Couldn't load this driver. Try again.")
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
        pullOutTime: d.pullOutTime ?? "04:00",
        pullInTime: d.pullInTime ?? "19:00",
        street: d.address?.street ?? "",
        city: d.address?.city ?? "",
        state: d.address?.state ?? "",
        zipcode: d.address?.zipcode ?? "",
        bloodGroup: d.bloodGroup ?? "",
        organDonor: d.organDonor,
        emergencyContactName: d.emergencyContactName ?? "",
        emergencyContactNumber: d.emergencyContactNumber ?? "",
        licenseNo: d.licenseNo ?? "",
        licenseIssueDate: d.licenseIssueDate ?? "",
        licenseClass: d.licenseClass ?? "LMV",
        licenseExpiryDate: d.licenseExpiryDate ?? "",
      },
    })
    setOpen(true)
  }

  return (
    <>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation()
          handleClick()
        }}
        disabled={loading}
        className="text-muted-foreground hover:text-foreground"
        aria-label="Edit driver"
      >
        {loading ? <Loader2 className="size-4 animate-spin" /> : <Pencil className="size-4" />}
      </button>
      {values ? (
        <DriverEditDialog
          driverId={driverId}
          driverUuid={values.uuid}
          email={values.email}
          defaultValues={values.defaultValues}
          open={open}
          onOpenChange={setOpen}
        />
      ) : null}
    </>
  )
}
