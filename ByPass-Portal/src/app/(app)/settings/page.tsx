import type { Metadata } from "next"
import Link from "next/link"
import { Building2, Crown, Eye, EyeOff, Palette, PencilLine, Ruler, Settings, ShieldCheck, UserRound, UsersRound } from "lucide-react"

import { ChangePasswordDialog, ProfileForm, SettingsSignOutButton, ThemePicker } from "@/components/settings/settings-client"
import { MetricsForm } from "@/components/metrics/metrics-form"
import { OrgProfileForm } from "@/components/settings/org-profile-form"
import { PageHeader, PageShell } from "@/components/shared/page-header"
import { PersonAvatar } from "@/components/shared/person-avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { TwoStepSection } from "@/components/settings/two-step-section"
import { requireCurrentUser } from "@/lib/auth/current-user"
import { getMfaState } from "@/lib/auth/mfa-server"
import { FEATURES, LEVEL_LABEL, accessRoleLabel, type AccessLevel } from "@/lib/auth/access"
import { getOrgMetrics } from "@/lib/data/org-metrics"
import { getOrgOwnerName, getOrgProfile } from "@/lib/data/org-profile"
import { parseAddress } from "@/lib/data/schedule"
import { createClient } from "@/lib/supabase/server"

export const metadata: Metadata = { title: "Settings" }

function SectionTitle({ icon: Icon, children }: { icon: typeof Settings; children: React.ReactNode }) {
  return (
    <CardTitle className="flex items-center gap-2">
      <span className="bg-primary/10 text-primary flex size-7 items-center justify-center rounded-lg">
        <Icon className="size-3.5" aria-hidden />
      </span>
      {children}
    </CardTitle>
  )
}

function AccessLine({ label, level }: { label: string; level: AccessLevel }) {
  const Icon = level === "edit" ? PencilLine : level === "view" ? Eye : EyeOff
  return (
    <p className="flex items-center justify-between gap-2 text-sm">
      <span className={level === "none" ? "text-muted-foreground" : ""}>{label}</span>
      <span
        className={
          level === "edit"
            ? "text-primary flex items-center gap-1 text-xs font-medium"
            : "text-muted-foreground flex items-center gap-1 text-xs"
        }
      >
        <Icon className="size-3.5" aria-hidden />
        {LEVEL_LABEL[level]}
      </span>
    </p>
  )
}

export default async function SettingsPage() {
  const user = await requireCurrentUser()
  const supabase = await createClient()

  const [{ data: profile }, mfa] = await Promise.all([
    supabase.from("users").select("mobile, address").eq("uuid", user.uuid).maybeSingle(),
    getMfaState(),
  ])
  const address = parseAddress(profile?.address)
  const [metrics, org, ownerName] = user.orgId
    ? await Promise.all([getOrgMetrics(user.orgId), getOrgProfile(user.orgId), getOrgOwnerName(user.orgId)])
    : [null, null, null]
  const isOwner = user.isOrgAdmin

  return (
    <PageShell>
      <PageHeader
        icon={Settings}
        eyebrow="Admin"
        title="Settings"
        description={
          isOwner
            ? "Your profile, your organization (name, location, time zone), metrics and currency, how the console looks, and how you sign in."
            : "Your profile, what you have access to, how the console looks, and how you sign in."
        }
      />

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="grid content-start gap-5">
          <Card>
            <CardHeader>
              <SectionTitle icon={UserRound}>Your profile</SectionTitle>
              <CardDescription>Shown to drivers in support replies and on records you create.</CardDescription>
            </CardHeader>
            <CardContent>
              <ProfileForm
                initial={{
                  name: user.name ?? "",
                  mobile: profile?.mobile ?? "",
                  street: address?.street ?? "",
                  city: address?.city ?? "",
                  state: address?.state ?? "",
                  zipcode: address?.zipcode ?? "",
                }}
              />
            </CardContent>
          </Card>

          {isOwner && org ? (
            <Card id="organization">
              <CardHeader>
                <SectionTitle icon={Building2}>Organization profile</SectionTitle>
                <CardDescription>
                  You own this organization. Its name, location and time zone apply to everyone on your team.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <OrgProfileForm
                  profileSupported={org.profileSupported}
                  initial={{
                    name: org.name,
                    timeZone: org.timeZone,
                    place:
                      org.city && org.latitude !== null && org.longitude !== null
                        ? { city: org.city, region: org.region, country: org.country, latitude: org.latitude, longitude: org.longitude }
                        : null,
                  }}
                />
              </CardContent>
            </Card>
          ) : null}

          {metrics ? (
            <Card id="metrics">
              <CardHeader>
                <SectionTitle icon={Ruler}>Metrics &amp; currency</SectionTitle>
                <CardDescription>
                  How distances, rates and money are shown and entered across the console, driver pay and billing.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <MetricsForm
                  initial={{ distanceUnit: metrics.distanceUnit, currency: metrics.currency }}
                  canEdit={user.isOrgAdmin}
                  unitSupported={metrics.unitSupported}
                />
              </CardContent>
            </Card>
          ) : null}

          <Card>
            <CardHeader>
              <SectionTitle icon={Palette}>Appearance</SectionTitle>
              <CardDescription>Pick a theme. System follows your computer&apos;s light or dark setting.</CardDescription>
            </CardHeader>
            <CardContent>
              <ThemePicker />
            </CardContent>
          </Card>
        </div>

        <div className="grid content-start gap-5">
          <Card>
            <CardContent className="flex items-center gap-3">
              <PersonAvatar name={user.name ?? user.email} size="lg" />
              <div className="min-w-0">
                <p className="truncate font-semibold">{user.name || "—"}</p>
                <p className="text-muted-foreground truncate text-sm">{user.email}</p>
                <Badge variant={isOwner ? "soft" : "secondary"} className="mt-1 gap-1">
                  {isOwner ? <Crown className="size-3" aria-hidden /> : null}
                  {isOwner ? "Owner" : accessRoleLabel(user.access)}
                </Badge>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <SectionTitle icon={Building2}>{isOwner ? "Your organization" : "Organization"}</SectionTitle>
              <CardDescription>{org?.name ?? user.org?.name ?? "Not linked to an organization"}</CardDescription>
            </CardHeader>
            {isOwner ? (
              <CardContent className="grid gap-3">
                <p className="flex items-start gap-2 text-sm">
                  <Crown className="text-primary mt-0.5 size-4 shrink-0" aria-hidden />
                  <span>
                    You are the <strong>owner</strong>. You have full access to every feature, and you decide what each
                    team member can see and change.
                  </span>
                </p>
                <Button asChild variant="outline" size="sm" className="justify-self-start">
                  <Link href="/team">
                    <UsersRound className="size-4" />
                    Manage team &amp; access
                  </Link>
                </Button>
              </CardContent>
            ) : user.orgId ? (
              <CardContent className="grid gap-1.5">
                <p className="text-muted-foreground mb-1 text-xs font-semibold tracking-wide uppercase">Your access</p>
                {FEATURES.map((f) => (
                  <AccessLine key={f.id} label={f.label} level={user.access[f.id]} />
                ))}
                <p className="text-muted-foreground mt-2 text-xs">
                  {ownerName ? `${ownerName} (owner)` : "Your organization owner"} sets this under Team &amp; Access.
                </p>
              </CardContent>
            ) : null}
          </Card>

          <Card id="security">
            <CardHeader>
              <SectionTitle icon={ShieldCheck}>Security</SectionTitle>
              <CardDescription>Signed in as {user.email}</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4">
              <TwoStepSection on={mfa?.hasVerifiedFactor ?? false} required={isOwner} />
              <div className="flex flex-wrap items-center gap-2 border-t pt-4">
                <ChangePasswordDialog twoStepOn={mfa?.hasVerifiedFactor ?? false} />
                <SettingsSignOutButton />
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </PageShell>
  )
}
