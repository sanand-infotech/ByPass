import Link from "next/link"
import { notFound } from "next/navigation"
import type { Metadata } from "next"
import {
  CalendarCheck2,
  CalendarPlus,
  CheckCircle2,
  ClipboardList,
  Gauge,
  Mail,
  MapPin,
  Phone,
  Receipt,
  XCircle,
} from "lucide-react"

import { Card, Field } from "@/components/drivers/profile/profile-sections"
import { PassengerProfileActions } from "@/components/passengers/passenger-row-actions"
import { TripDefaultsDialog } from "@/components/passengers/trip-defaults-dialog"
import { NoOrgNotice, PageShell, ProfileHero } from "@/components/shared/page-header"
import { PersonAvatar } from "@/components/shared/person-avatar"
import { StatGrid, StatTile } from "@/components/shared/stat-tile"
import { TripCreateDialog } from "@/components/trips/trip-create-dialog"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { requireFeature } from "@/lib/auth/require-feature"
import { canControlDispatch, canControlPassengers } from "@/lib/auth/permissions"
import { serverToday } from "@/lib/data/dashboard"
import { getPassengerProfile, type PassengerTrip } from "@/lib/data/passenger-profile"
import { getPassengerTripDefaults } from "@/lib/data/passenger-defaults"
import { getFundingSources } from "@/lib/data/funding-sources"
import { createClient } from "@/lib/supabase/server"
import { formatSpaceType } from "@/lib/format/trip-display"
import { getAssignableDrivers } from "@/lib/data/trips"
import { formatTimeOrWillCall, TRIP_STATUS_LABEL, tripStatusVariant } from "@/lib/format/trip-display"

export const metadata: Metadata = { title: "Passenger Profile" }

const shortDate = (d: string | null) =>
  d
    ? new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })
    : "No date"

/** Opens the trip in the Trips page's details dialog, on its own day. */
const tripHref = (t: PassengerTrip) => (t.date ? `/trips?trip=${t.id}&from=${t.date}&to=${t.date}` : `/trips?trip=${t.id}`)

function TripList({ trips, empty }: { trips: PassengerTrip[]; empty: string }) {
  if (trips.length === 0) return <p className="text-muted-foreground py-4 text-center text-sm">{empty}</p>
  return (
    <ul className="divide-y rounded-xl border text-sm">
      {trips.map((t) => (
        <li key={t.id}>
          <Link href={tripHref(t)} className="hover:bg-muted/50 flex items-start justify-between gap-3 px-3 py-2.5 transition-colors">
            <div className="min-w-0 flex-1">
              <p className="font-medium">
                {shortDate(t.date)} · {formatTimeOrWillCall(t.time)}
                <span className="text-muted-foreground font-mono text-xs"> #{t.tripNumber}</span>
              </p>
              <p className="text-muted-foreground truncate text-xs">
                {t.pickup} → {t.dropoff}
              </p>
              <p className="text-muted-foreground truncate text-xs">
                {t.driverName ?? "Unassigned"}
                {t.fundingSource ? ` · ${t.fundingSource}` : ""}
              </p>
            </div>
            {t.status ? <Badge variant={tripStatusVariant(t.status)}>{TRIP_STATUS_LABEL[t.status]}</Badge> : null}
          </Link>
        </li>
      ))}
    </ul>
  )
}

export default async function PassengerProfilePage({ params }: PageProps<"/passengers/[id]">) {
  const user = await requireFeature("passengers")
  const passengerId = Number((await params).id)
  if (!user.orgId) return <NoOrgNotice />
  if (!Number.isInteger(passengerId) || passengerId <= 0) notFound()

  const { dateStr: today } = serverToday()
  const canBook = canControlDispatch(user)
  const canEditPassenger = canControlPassengers(user)
  const supabase = await createClient()
  const [profile, drivers, defaults, fundingSources] = await Promise.all([
    getPassengerProfile(user.orgId, passengerId, today),
    canBook || canEditPassenger ? getAssignableDrivers(user.orgId) : Promise.resolve([]),
    getPassengerTripDefaults(supabase, user.orgId, [passengerId]),
    getFundingSources(user.orgId),
  ])
  if (!profile) notFound()
  const td = defaults.byId.get(passengerId) ?? { spaceType: null, fundingSourceId: null, preferredDriverId: null, homePhone: null, language: null }
  const tdFunding = td.fundingSourceId ? fundingSources.find((f) => f.id === td.fundingSourceId)?.name ?? `#${td.fundingSourceId}` : null
  const tdDriver = td.preferredDriverId ? drivers.find((x) => x.id === td.preferredDriverId)?.name ?? `Driver #${td.preferredDriverId}` : null

  const { detail: d, extra, stats } = profile
  const name = [d.firstName, d.lastName].filter(Boolean).join(" ") || `Passenger #${d.id}`
  const address = d.address
    ? [d.address.street, d.address.city, d.address.state, d.address.zipcode].filter(Boolean).join(", ")
    : [extra.homeAddress, extra.homeAddress2].filter(Boolean).join(", ")
  const allTrips = `/trips?q=${encodeURIComponent(name)}`

  return (
    <PageShell>
      <ProfileHero
        back={{ href: "/passengers", label: "All passengers" }}
        media={<PersonAvatar name={name} size="lg" />}
        title={name}
        badges={
          <>
            <Badge variant={d.isActive ? "success" : "outline"}>{d.isActive ? "Active" : "Disabled"}</Badge>
            {d.clientCode ? <Badge variant="soft">ID {d.clientCode}</Badge> : null}
          </>
        }
        meta={
          <>
            {d.mobile ? (
              <a href={`tel:${d.mobile}`} className="hover:text-primary inline-flex items-center gap-1.5">
                <Phone className="size-3.5" aria-hidden /> {d.mobile}
              </a>
            ) : null}
            {d.email ? (
              <a href={`mailto:${d.email}`} className="hover:text-primary inline-flex items-center gap-1.5">
                <Mail className="size-3.5" aria-hidden /> {d.email}
              </a>
            ) : null}
            {address ? (
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="size-3.5" aria-hidden /> {address}
              </span>
            ) : null}
            {!d.mobile && !d.email && !address ? <span>No contact details</span> : null}
          </>
        }
        actions={
          <>
            <Button variant="outline" size="sm" asChild>
              <Link href={allTrips}>
                <ClipboardList className="size-3.5" /> All trips
              </Link>
            </Button>
            <Button variant="outline" size="sm" asChild>
              <Link href={`/reports?tab=billing&bill=passenger&passenger=${d.id}`}>
                <Receipt className="size-3.5" /> Bill
              </Link>
            </Button>
            {canEditPassenger ? <PassengerProfileActions passengerId={d.id} isActive={d.isActive} /> : null}
            {canBook && d.isActive ? (
              <TripCreateDialog
                drivers={drivers}
                defaultDate={today}
                passengerId={d.id}
                trigger={
                  <Button size="sm">
                    <CalendarPlus className="size-3.5" /> Book trip
                  </Button>
                }
              />
            ) : null}
          </>
        }
      />

      <StatGrid>
        <StatTile label="Trips" value={stats.total} hint={`${stats.last30} in the last 30 days`} icon={ClipboardList} tone="primary" href={allTrips} />
        <StatTile label="Upcoming" value={stats.upcoming} hint="Booked from today" icon={CalendarCheck2} tone="info" />
        <StatTile label="Completed" value={stats.completed} hint={`${stats.miles.toLocaleString("en-US")} miles ridden`} icon={CheckCircle2} tone="success" />
        <StatTile label="Cancelled" value={stats.cancelled} icon={XCircle} tone={stats.cancelled ? "destructive" : "default"} />
      </StatGrid>

      <div className="grid gap-4 lg:grid-cols-2 [&>*]:min-w-0">
        <Card title="Profile">
          <div className="grid grid-cols-2 gap-4">
            <Field label="Client code" value={d.clientCode} />
            <Field label="Date of birth" value={d.dob ? shortDate(d.dob) : null} />
            <Field label="Mobile" value={d.mobile} />
            <Field label="Email" value={d.email} />
            <Field label="County" value={extra.county} />
            <Field label="Drop-off phone" value={extra.dropOffPhone} />
          </div>
          <Field label="Home address" value={address} />
          {extra.dropOffAddress ? <Field label="Usual drop-off" value={extra.dropOffAddress} /> : null}
          <Field label="Comment" value={d.comment} />
        </Card>

        <Card
          title="Trip defaults"
          action={
            canEditPassenger && defaults.enabled ? (
              <TripDefaultsDialog
                passengerId={d.id}
                initial={td}
                fundingSources={fundingSources.filter((f) => f.isActive || f.id === td.fundingSourceId).map((f) => ({ id: f.id, name: f.name }))}
                drivers={drivers.map((x) => ({ id: x.id, name: x.name }))}
              />
            ) : null
          }
        >
          {defaults.enabled ? (
            <div className="grid grid-cols-2 gap-4">
              <Field label="Space type" value={td.spaceType ? formatSpaceType(td.spaceType) : null} />
              <Field label="Funding source" value={tdFunding} />
              <Field label="Preferred driver" value={tdDriver} />
              <Field label="Language" value={td.language} />
              <Field label="Home phone" value={td.homePhone} />
            </div>
          ) : (
            <p className="text-muted-foreground text-sm">Trip defaults aren&apos;t enabled in this database yet.</p>
          )}
          <p className="text-muted-foreground text-xs">New trips for this passenger start with these values.</p>
        </Card>

        <Card title="Where they go">
          {profile.places.length === 0 ? (
            <p className="text-muted-foreground py-4 text-center text-sm">No trips yet.</p>
          ) : (
            <ul className="divide-y rounded-xl border text-sm">
              {profile.places.map((p) => (
                <li key={p.address} className="flex items-center justify-between gap-3 px-3 py-2">
                  <span className="flex min-w-0 items-center gap-2">
                    <MapPin className="text-muted-foreground size-3.5 shrink-0" aria-hidden />
                    <span className="truncate">{p.address}</span>
                  </span>
                  <span className="text-muted-foreground shrink-0 tabular-nums">
                    {p.trips} trip{p.trips === 1 ? "" : "s"}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {profile.fundingSources.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <Gauge className="text-muted-foreground size-3.5" aria-hidden />
              <span className="text-muted-foreground">Funded by</span>
              {profile.fundingSources.map((s) => (
                <Badge key={s.name} variant="soft">
                  {s.name} · {s.trips}
                </Badge>
              ))}
            </div>
          ) : null}
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2 [&>*]:min-w-0">
        <Card title="Upcoming trips">
          <TripList trips={profile.upcoming} empty="Nothing booked from today on." />
        </Card>
        <Card
          title="Recent trips"
          action={
            <Link href={allTrips} className="text-muted-foreground text-xs underline">
              All trips
            </Link>
          }
        >
          <TripList trips={profile.recent} empty="No past trips yet." />
        </Card>
      </div>
    </PageShell>
  )
}
