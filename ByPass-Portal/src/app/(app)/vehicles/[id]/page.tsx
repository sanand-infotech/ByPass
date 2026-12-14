import Link from "next/link"
import { notFound } from "next/navigation"
import type { Metadata } from "next"
import { Pencil, Truck, UserRound } from "lucide-react"

import {
  DetailsSection,
  DocumentsSection,
  AssignmentsSection,
  DriversSection,
  ExpiryBadge,
  OdometerSection,
  StatsRow,
  TripsSection,
} from "@/components/vehicles/profile/vehicle-sections"
import { VehicleFormDialog } from "@/components/vehicles/vehicle-form-dialog"
import { AssignDriverButton, UnassignVehicleButton } from "@/components/vehicles/assignment"
import { NoOrgNotice, PageShell, ProfileHero } from "@/components/shared/page-header"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { requireFeature } from "@/lib/auth/require-feature"
import { canControlDrivers, canControlVehicles } from "@/lib/auth/permissions"
import { getVehicleProfile } from "@/lib/data/vehicle-profile"
import { getAssignableDrivers } from "@/lib/data/trips"

export const metadata: Metadata = { title: "Vehicle Profile" }

export default async function VehicleProfilePage({ params }: PageProps<"/vehicles/[id]">) {
  const user = await requireFeature("vehicles")
  const vehicleId = Number((await params).id)

  if (!user.orgId) {
    return <NoOrgNotice />
  }
  if (!Number.isInteger(vehicleId) || vehicleId <= 0) notFound()

  const canEdit = canControlVehicles(user)
  const canAssign = canEdit || canControlDrivers(user)
  const [profile, drivers] = await Promise.all([
    getVehicleProfile(user.orgId, vehicleId),
    canAssign ? getAssignableDrivers(user.orgId) : Promise.resolve([]),
  ])
  if (!profile) notFound()
  const { vehicle: v } = profile
  const title = v.name || [v.make, v.model].filter(Boolean).join(" ") || `Vehicle #${v.id}`

  return (
    <PageShell>
      <ProfileHero
        back={{ href: "/vehicles", label: "All vehicles" }}
        media={
          <span className="bg-primary/12 text-primary ring-primary/15 flex size-14 shrink-0 items-center justify-center rounded-2xl ring-1">
            <Truck className="size-6" aria-hidden />
          </span>
        }
        title={title}
        badges={
          <>
            <Badge variant={v.inActive ? "outline" : "success"}>{v.inActive ? "Inactive" : "Active"}</Badge>
            <ExpiryBadge date={v.expiration} label="Registration" />
          </>
        }
        meta={
          <>
            <span>
              {[v.licensePlate, [v.year, v.make, v.model].filter(Boolean).join(" "), v.color].filter(Boolean).join(" · ") ||
                "No details on file"}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <UserRound className="size-3.5" aria-hidden />
              {v.driverId ? (
                <Link href={`/drivers/${v.driverId}`} className="text-foreground hover:text-primary font-medium">
                  {profile.currentDriverName}
                </Link>
              ) : (
                <span className="text-warning font-medium">No driver assigned</span>
              )}
            </span>
          </>
        }
        actions={
          <>
          {canAssign ? (
            <>
              <AssignDriverButton vehicleId={v.id} vehicleLabel={title} currentDriverId={v.driverId} drivers={drivers} />
              {v.driverId ? (
                <UnassignVehicleButton vehicleId={v.id} label={title} from={profile.currentDriverName ?? "the driver"} />
              ) : null}
            </>
          ) : null}
          {canEdit ? (
          <VehicleFormDialog
            mode="edit"
            vehicleId={v.id}
            drivers={drivers}
            defaultValues={{
              name: v.name ?? "",
              make: v.make ?? "",
              model: v.model ?? "",
              color: v.color ?? "",
              year: v.year ?? "",
              smartphoneLogin: v.smartphoneLogin ?? "",
              vehicleGroup: v.vehicleGroup ?? "",
              capacityType: v.capacityType ?? "",
              vin: v.vin ?? "",
              others: v.others ?? "",
              licensePlate: v.licensePlate ?? "",
              expiration: v.expiration ?? "",
              masVehicleType: v.masVehicleType ?? "",
              comment: v.comment ?? "",
              logisticCare: v.logisticCare ?? "",
              driverId: v.driverId ? String(v.driverId) : "",
              inActive: v.inActive,
            }}
            trigger={
              <Button variant="outline" size="sm">
                <Pencil className="size-3.5" />
                Edit vehicle
              </Button>
            }
          />
        ) : null}
          </>
        }
      />

      <StatsRow p={profile} />

      <div className="grid gap-4 lg:grid-cols-2">
        <DriversSection p={profile} />
        <DetailsSection p={profile} />
      </div>

      <DocumentsSection p={profile} canView={canControlDrivers(user)} />
      <AssignmentsSection p={profile} />
      <TripsSection p={profile} />
      <OdometerSection p={profile} />
    </PageShell>
  )
}
