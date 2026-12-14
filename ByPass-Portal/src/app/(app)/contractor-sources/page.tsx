import Link from "next/link"
import type { Metadata } from "next"
import { Building2, Pencil, Plus } from "lucide-react"

import { FundingSourceDialog } from "@/components/contractor-sources/funding-source-dialog"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { requireFeature } from "@/lib/auth/require-feature"
import { getOrgMetrics } from "@/lib/data/org-metrics"
import { formatMoney, formatRate } from "@/lib/metrics/units"
import { canEdit as canEditFeature } from "@/lib/auth/permissions"
import { getFundingSources } from "@/lib/data/funding-sources"
import { NoOrgNotice, PageHeader, PageShell } from "@/components/shared/page-header"

export const metadata: Metadata = { title: "Contractor Sources" }

export default async function ContractorSourcesPage() {
  const user = await requireFeature("billing")

  if (!user.orgId) {
    return <NoOrgNotice />
  }

  const canEdit = canEditFeature(user, "billing")
  const [sources, metrics] = await Promise.all([getFundingSources(user.orgId), getOrgMetrics(user.orgId)])
  const orgMetrics = { distanceUnit: metrics.distanceUnit, currency: metrics.currency }

  return (
    <PageShell>
      <PageHeader
        icon={Building2}
        eyebrow="Admin"
        title="Contractor Sources"
        description={
          <>
            {sources.length} funding source{sources.length === 1 ? "" : "s"} configured. Set what each one is charged per
            trip under{" "}
            <Link href="/payment-profiles#source-billing" className="text-primary underline-offset-4 hover:underline">
              Payment Profiles → Contractor source billing
            </Link>
            .
          </>
        }
        actions={<>{canEdit ? (
          <FundingSourceDialog
            metrics={orgMetrics}
            trigger={
              <Button>
                <Plus className="size-4" />
                Add Source
              </Button>
            }
          />
        ) : null}</>}
      />

      {sources.length === 0 ? (
        <div className="bg-card/40 text-muted-foreground flex min-h-48 items-center justify-center rounded-xl border border-dashed p-8 text-sm">
          No contractor sources yet.
        </div>
      ) : (
        <div className="bg-card overflow-hidden rounded-xl border shadow-xs">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                {canEdit ? <TableHead className="w-12" /> : null}
                <TableHead>Name</TableHead>
                <TableHead>Organization</TableHead>
                <TableHead>Contact Person</TableHead>
                <TableHead>Phone</TableHead>
                <TableHead>Email</TableHead>
                <TableHead>Rate card</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Comment</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {sources.map((s) => (
                <TableRow key={s.id}>
                  {canEdit ? (
                    <TableCell>
                      <FundingSourceDialog
                        metrics={orgMetrics}
                        source={s}
                        trigger={
                          <button
                            type="button"
                            className="text-muted-foreground hover:text-foreground"
                            aria-label={`Edit ${s.name}`}
                          >
                            <Pencil className="size-4" />
                          </button>
                        }
                      />
                    </TableCell>
                  ) : null}
                  <TableCell className="font-medium">{s.name || "—"}</TableCell>
                  <TableCell>{s.orgName || "—"}</TableCell>
                  <TableCell>{s.contactPerson || "—"}</TableCell>
                  <TableCell>{s.contactNumber || "—"}</TableCell>
                  <TableCell>{s.email || "—"}</TableCell>
                  <TableCell className="whitespace-nowrap">
                    <span className="tabular-nums">
                      {s.baseRate != null || s.perMileRate != null
                        ? `${formatMoney(s.baseRate ?? 0, orgMetrics.currency)} + ${formatRate(s.perMileRate ?? 0, orgMetrics)}`
                        : "Org default"}
                    </span>
                    <span className="mt-1 flex flex-wrap gap-1">
                      {s.copay != null ? <Badge variant="outline">Co-pay ${s.copay.toFixed(2)}</Badge> : null}
                      {s.requiresAuthorization ? <Badge variant="outline">Auth required</Badge> : null}
                      {s.lockChargesAfterBilled ? <Badge variant="outline">Locks when billed</Badge> : null}
                    </span>
                  </TableCell>
                  <TableCell>
                    <Badge variant={s.isActive ? "secondary" : "destructive"}>
                      {s.isActive ? "Active" : "Inactive"}
                    </Badge>
                  </TableCell>
                  <TableCell className="max-w-56 truncate">{s.comment || "—"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </PageShell>
  )
}
