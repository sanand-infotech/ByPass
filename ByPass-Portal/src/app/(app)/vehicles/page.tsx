import type { Metadata } from "next"
import { Plus, Truck } from "lucide-react"

import { Button } from "@/components/ui/button"
import { NoOrgNotice, PageHeader, PageShell } from "@/components/shared/page-header"
import { VehicleFormDialog } from "@/components/vehicles/vehicle-form-dialog"
import { VehiclesTable } from "@/components/vehicles/vehicles-table"
import { requireFeature } from "@/lib/auth/require-feature"
import { canControlVehicles } from "@/lib/auth/permissions"
import { getAssignableDrivers } from "@/lib/data/trips"
import { getVehicles } from "@/lib/data/vehicles"
import { parseVehicleFilter } from "@/lib/vehicles/list"

export const metadata: Metadata = { title: "Vehicles" }

export default async function VehiclesPage({ searchParams }: PageProps<"/vehicles">) {
  const user = await requireFeature("vehicles")
  if (!user.orgId) return <NoOrgNotice />

  const params = await searchParams
  const q = Array.isArray(params.q) ? params.q[0] : params.q
  const canEdit = canControlVehicles(user)
  const [vehicles, drivers] = await Promise.all([getVehicles(user.orgId), getAssignableDrivers(user.orgId)])

  return (
    <PageShell>
      <PageHeader
        icon={Truck}
        eyebrow="People"
        title="Vehicles"
        description="Your fleet at a glance: who's driving what, and which registrations need renewing."
        actions={
          canEdit ? (
            <VehicleFormDialog
              mode="add"
              drivers={drivers}
              trigger={
                <Button>
                  <Plus className="size-4" />
                  Add vehicle
                </Button>
              }
            />
          ) : null
        }
      />
      <VehiclesTable
        vehicles={vehicles}
        drivers={drivers}
        canEdit={canEdit}
        initialFilter={parseVehicleFilter(params.status)}
        initialQuery={q ?? ""}
      />
    </PageShell>
  )
}
