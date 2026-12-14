import type { Metadata } from "next"
import { BadgeCheck } from "lucide-react"

import { VerificationView } from "@/components/verification/verification-view"
import { requireFeature } from "@/lib/auth/require-feature"
import { canControlDrivers } from "@/lib/auth/permissions"
import { getVerificationQueue } from "@/lib/data/verification"
import { NoOrgNotice, PageHeader, PageShell } from "@/components/shared/page-header"

export const metadata: Metadata = { title: "Driver Verification" }

const TABS = ["documents", "vehicles", "profile"] as const

export default async function DriverVerificationPage({ searchParams }: PageProps<"/driver-verification">) {
  const sp = await searchParams
  const tab = TABS.find((t) => t === sp.tab) ?? "documents"
  const user = await requireFeature("drivers")
  if (!user.orgId) {
    return <NoOrgNotice />
  }
  const queue = await getVerificationQueue(user.orgId)

  return (
    <PageShell>
      <PageHeader
        icon={BadgeCheck}
        eyebrow="People"
        title="Driver Verification"
        description={<>Review documents, vehicle paperwork and profile change requests submitted from the driver app.</>}
      />
      <VerificationView
        documents={queue.documents}
        vehicles={queue.vehicles}
        profileRequests={queue.profileRequests}
        canReview={canControlDrivers(user)}
        initialTab={tab}
        loadError={queue.error}
      />
    </PageShell>
  )
}
