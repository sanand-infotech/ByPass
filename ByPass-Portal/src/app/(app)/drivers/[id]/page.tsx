import Link from "next/link"
import { notFound } from "next/navigation"
import type { Metadata } from "next"
import { ClipboardList, Mail, Phone, Route } from "lucide-react"

import { DriverEditButton } from "@/components/drivers/driver-edit-button"
import { AssignVehicleButton, UnassignVehicleButton } from "@/components/vehicles/assignment"
import {
  Card,
  DocumentsSection,
  EarningsSection,
  Field,
  FeedbackSection,
  ShiftsSection,
  VehicleHistorySection,
  TicketsSection,
  TripsSection,
} from "@/components/drivers/profile/profile-sections"
import { ShiftPattern } from "@/components/drivers/profile/shift-pattern"
import { NoOrgNotice, PageShell, ProfileHero } from "@/components/shared/page-header"
import { PersonAvatar } from "@/components/shared/person-avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { requireFeature } from "@/lib/auth/require-feature"
import { canControlDrivers, canControlVehicles } from "@/lib/auth/permissions"
import { serverToday } from "@/lib/data/dashboard"
import { getDriverProfile } from "@/lib/data/driver-profile"
import { getShiftPattern } from "@/lib/data/shift-templates"
import { getVehicles } from "@/lib/data/vehicles"
import { parseRange } from "@/lib/drivers/profile-format"

export const metadata: Metadata = { title: "Driver Profile" }

export default async function DriverProfilePage({
  params,
  searchParams,
}: PageProps<"/drivers/[id]">) {
  const user = await requireFeature("drivers")
  const { id } = await params
  const sp = await searchParams
  const driverId = Number(id)

  if (!user.orgId) {
    return <NoOrgNotice />
  }
  if (!Number.isInteger(driverId) || driverId <= 0) notFound()

  const range = parseRange(sp.range)
  const canAssign = canControlVehicles(user) || canControlDrivers(user)
  const [profile, fleet, pattern] = await Promise.all([
    getDriverProfile(user.orgId, driverId, range),
    canAssign ? getVehicles(user.orgId) : Promise.resolve([]),
    getShiftPattern(user.orgId, driverId),
  ])
  if (!profile) notFound()

  const { detail, status } = profile
  const fullName = [detail.firstName, detail.lastName].filter(Boolean).join(" ") || "Unnamed driver"
  const addr = detail.address
  const addressText = addr
    ? [addr.street, addr.city, addr.state, addr.zipcode].filter(Boolean).join(", ")
    : status.data?.address

  return (
    <PageShell>
      <ProfileHero
        back={{ href: "/drivers", label: "All drivers" }}
        media={
          <PersonAvatar
            name={fullName}
            size="lg"
            status={status.data ? (status.data.isInactive ? "offline" : status.data.onBreak ? "away" : "online") : undefined}
          />
        }
        title={fullName}
        badges={
          status.data ? (
            <>
              <Badge variant={status.data.isInactive ? "outline" : "success"}>{status.data.isInactive ? "Inactive" : "Active"}</Badge>
              {status.data.onBreak ? <Badge variant="warning">On break</Badge> : null}
              {status.data.lastEvent ? <Badge variant="info">{status.data.lastEvent}</Badge> : null}
            </>
          ) : null
        }
        meta={
          <>
            {detail.mobile ? (
              <a href={`tel:${detail.mobile}`} className="hover:text-primary inline-flex items-center gap-1.5">
                <Phone className="size-3.5" aria-hidden /> {detail.mobile}
              </a>
            ) : null}
            {detail.email ? (
              <a href={`mailto:${detail.email}`} className="hover:text-primary inline-flex items-center gap-1.5">
                <Mail className="size-3.5" aria-hidden /> {detail.email}
              </a>
            ) : null}
            {!detail.mobile && !detail.email ? <span>No contact details</span> : null}
          </>
        }
        actions={
          <>
            <Button variant="outline" size="sm" asChild>
              <Link href={`/trips?q=${encodeURIComponent(fullName)}`}>
                <ClipboardList className="size-3.5" /> Trips
              </Link>
            </Button>
            <Button variant="outline" size="sm" asChild>
              <Link href={`/track-record?driver=${detail.id}`}>
                <Route className="size-3.5" /> Track record
              </Link>
            </Button>
            {canControlDrivers(user) ? <DriverEditButton driverId={detail.id} /> : null}
          </>
        }
      />

      <EarningsSection
        driverId={detail.id}
        earnings={profile.earnings.data}
        error={profile.earnings.error}
        range={range}
      />

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Profile" error={status.error}>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Client code" value={detail.clientCode} />
            <Field label="Date of birth" value={detail.dob} />
            <Field label="Mobile" value={detail.mobile} />
            <Field label="Alternate phone" value={status.data?.alternatePhone} />
            <Field label="Blood group" value={detail.bloodGroup} />
            <Field label="Organ donor" value={detail.organDonor ? "Yes" : "No"} />
            <Field label="Emergency contact" value={detail.emergencyContactName} />
            <Field label="Emergency number" value={detail.emergencyContactNumber} />
          </div>
          <Field label="Address" value={addressText} />
          <Field label="Comment" value={detail.comment} />
        </Card>

        <Card title="Licence, vehicle & shift" error={profile.vehicle.error}>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Licence no." value={detail.licenseNo} />
            <Field label="Licence class" value={detail.licenseClass} />
            <Field label="Issued" value={detail.licenseIssueDate} />
            <Field label="Expires" value={detail.licenseExpiryDate} />
            <Field label="Scheduled pull-out" value={detail.pullOutTime} />
            <Field label="Scheduled pull-in" value={detail.pullInTime} />
          </div>
          <div>
            <div className="flex items-center justify-between gap-2">
              <p className="text-muted-foreground text-xs font-medium tracking-wide uppercase">
                Assigned vehicle{profile.vehicle.data.length === 1 ? "" : "s"}
              </p>
              {canAssign && !status.data?.isInactive ? (
                <AssignVehicleButton
                  driverId={detail.id}
                  driverName={fullName}
                  vehicles={fleet.map((v) => ({
                    id: v.id,
                    label: v.name || [v.make, v.model].filter(Boolean).join(" ") || `Vehicle #${v.id}`,
                    plate: v.licensePlate,
                    driverId: v.driverId,
                    driverName: v.driverName,
                    inActive: v.inActive,
                  }))}
                />
              ) : null}
            </div>
            {profile.vehicle.data.length === 0 ? (
              <p className="text-muted-foreground mt-1 text-sm">No vehicle assigned</p>
            ) : (
              <ul className="mt-2 divide-y rounded-xl border text-sm">
                {profile.vehicle.data.map((v) => {
                  const label = v.name || [v.make, v.model].filter(Boolean).join(" ") || `Vehicle #${v.id}`
                  return (
                    <li key={v.id} className="flex items-center justify-between gap-2 px-3 py-2">
                      <Link href={`/vehicles/${v.id}`} className="hover:text-primary min-w-0">
                        <span className="block truncate font-medium">{label}</span>
                        <span className="text-muted-foreground block truncate text-xs">
                          {[v.licensePlate, [v.make, v.model].filter(Boolean).join(" ")].filter(Boolean).join(" · ") || "No details"}
                        </span>
                      </Link>
                      {canAssign ? <UnassignVehicleButton vehicleId={v.id} label={label} from={fullName} /> : null}
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        </Card>
      </div>

      <DocumentsSection data={profile.documents.data} error={profile.documents.error} />
      <FeedbackSection data={profile.feedback.data} error={profile.feedback.error} />

      <div className="grid gap-4 lg:grid-cols-2">
        <TripsSection data={profile.trips.data} error={profile.trips.error} />
        <ShiftsSection data={profile.shifts.data} error={profile.shifts.error} />
      </div>

      {pattern.enabled ? (
        <Card title="Usual weekly shifts" error={pattern.error}>
          <ShiftPattern
            driverId={detail.id}
            days={pattern.days}
            canEdit={canControlDrivers(user)}
            today={serverToday().dateStr}
            vehicles={fleet.map((v) => ({
              id: v.id,
              label: v.name || [v.make, v.model].filter(Boolean).join(" ") || `Vehicle #${v.id}`,
            }))}
          />
        </Card>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <VehicleHistorySection data={profile.vehicleHistory.data} error={profile.vehicleHistory.error} />
        <TicketsSection data={profile.tickets.data} error={profile.tickets.error} />
      </div>
    </PageShell>
  )
}
