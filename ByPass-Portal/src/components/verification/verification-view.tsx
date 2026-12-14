"use client"

import { useState } from "react"
import { CheckCircle2, ExternalLink } from "lucide-react"
import { toast } from "sonner"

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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import {
  getDocumentSignedUrl,
  reviewDocument,
  reviewProfileRequest,
  reviewVehiclePaperwork,
} from "@/lib/actions/verification"
import type {
  DocumentItem,
  ProfileRequestItem,
  VehiclePaperworkItem,
} from "@/lib/data/verification"
import {
  allowedDecisions,
  DOCUMENT_KIND_LABEL,
  noteRequired,
  STATUS_LABEL,
  type ReviewDecision,
  type ReviewStatus,
} from "@/lib/verification/rules"

import { ReviewDialog } from "./review-dialog"

const when = (iso: string | null | undefined) =>
  iso
    ? new Date(iso).toLocaleString("en-US", { month: "short", day: "2-digit", year: "numeric", hour: "numeric", minute: "2-digit" })
    : "—"

function statusVariant(s: string): "default" | "secondary" | "destructive" | "outline" {
  if (s === "verified" || s === "approved") return "default"
  if (s === "rejected") return "destructive"
  if (s === "submitted" || s === "change_requested" || s === "pending") return "secondary"
  return "outline"
}

const DECISION_COPY: Record<ReviewDecision, { label: string; title: string; destructive?: boolean }> = {
  verified: { label: "Verify", title: "Verify this item" },
  rejected: { label: "Reject", title: "Reject this item", destructive: true },
  change_approved: { label: "Approve change", title: "Approve the change request" },
  change_denied: { label: "Deny change", title: "Deny the change request", destructive: true },
}

type Target =
  | { kind: "doc" | "vehicle"; id: number; decision: ReviewDecision; who: string }
  | { kind: "profile"; id: number; decision: "approved" | "rejected"; who: string }

function Empty({ children }: { children: React.ReactNode }) {
  return (
    <div className="text-muted-foreground bg-card/60 flex min-h-32 flex-col items-center justify-center gap-2 rounded-2xl border border-dashed p-8 text-center text-sm">
      <CheckCircle2 className="text-success size-6" aria-hidden />
      {children}
    </div>
  )
}

export function VerificationView({
  documents,
  vehicles,
  profileRequests,
  canReview,
  loadError,
  initialTab = "documents",
}: {
  documents: DocumentItem[]
  vehicles: VehiclePaperworkItem[]
  profileRequests: ProfileRequestItem[]
  canReview: boolean
  loadError?: string
  initialTab?: "documents" | "vehicles" | "profile"
}) {
  const [target, setTarget] = useState<Target | null>(null)
  const [opening, setOpening] = useState<number | null>(null)

  const pendingDocs = documents.filter((d) => allowedDecisions(d.review_status as ReviewStatus).length > 0).length
  const pendingVehicles = vehicles.filter((d) => allowedDecisions(d.review_status as ReviewStatus).length > 0).length
  const pendingProfile = profileRequests.filter((r) => r.status === "pending").length

  async function openDocument(d: DocumentItem) {
    setOpening(d.id)
    try {
      const res = await getDocumentSignedUrl(d.storage_path)
      if (res.ok) window.open(res.url, "_blank", "noopener,noreferrer")
      else toast.error(res.error)
    } catch {
      toast.error("Could not open the document.")
    } finally {
      setOpening(null)
    }
  }

  function ReviewButtons({ status, onPick, who, kind, id }: {
    status: ReviewStatus
    onPick: (t: Target) => void
    who: string
    kind: "doc" | "vehicle"
    id: number
  }) {
    if (!canReview) return null
    const decisions = allowedDecisions(status)
    if (decisions.length === 0) return <span className="text-muted-foreground text-xs">No action</span>
    return (
      <div className="flex gap-2">
        {decisions.map((decision) => (
          <Button
            key={decision}
            size="sm"
            variant={DECISION_COPY[decision].destructive ? "outline" : "default"}
            onClick={() => onPick({ kind, id, decision, who })}
          >
            {DECISION_COPY[decision].label}
          </Button>
        ))}
      </div>
    )
  }

  const dialog = (() => {
    if (!target) return null
    if (target.kind === "profile") {
      const approve = target.decision === "approved"
      return {
        title: approve ? "Approve profile change" : "Reject profile change",
        description: `${target.who}. ${approve ? "The new value is applied to the driver's profile immediately." : "The driver is told why."}`,
        confirmLabel: approve ? "Approve" : "Reject",
        destructive: !approve,
        required: !approve,
        run: (note: string) => reviewProfileRequest({ id: target.id, decision: target.decision as "approved" | "rejected", note }),
      }
    }
    const copy = DECISION_COPY[target.decision]
    return {
      title: copy.title,
      description: target.who,
      confirmLabel: copy.label,
      destructive: copy.destructive,
      required: noteRequired(target.decision),
      run: (note: string) =>
        target.kind === "doc"
          ? reviewDocument({ id: target.id, decision: target.decision as ReviewDecision, note })
          : reviewVehiclePaperwork({ id: target.id, decision: target.decision as ReviewDecision, note }),
    }
  })()

  return (
    <>
      {loadError ? (
        <p className="text-destructive text-sm">Some data could not be loaded: {loadError}</p>
      ) : null}
      <Tabs defaultValue={initialTab}>
        <TabsList>
          <TabsTrigger value="documents">Documents{pendingDocs ? ` (${pendingDocs})` : ""}</TabsTrigger>
          <TabsTrigger value="vehicles">Vehicle paperwork{pendingVehicles ? ` (${pendingVehicles})` : ""}</TabsTrigger>
          <TabsTrigger value="profile">Profile changes{pendingProfile ? ` (${pendingProfile})` : ""}</TabsTrigger>
        </TabsList>

        <TabsContent value="documents">
          {documents.length === 0 ? (
            <Empty>No documents have been submitted yet.</Empty>
          ) : (
            <div className="bg-card overflow-hidden rounded-2xl border">
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead>Driver</TableHead>
                    <TableHead>Document</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Updated</TableHead>
                    <TableHead>Note</TableHead>
                    <TableHead />
                    <TableHead>Review</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {documents.map((d) => (
                    <TableRow key={d.id}>
                      <TableCell>
                        {d.driverName}
                        {d.vehicleName ? <span className="text-muted-foreground block text-xs">for {d.vehicleName}</span> : null}
                      </TableCell>
                      <TableCell>{DOCUMENT_KIND_LABEL[d.kind] ?? d.kind}</TableCell>
                      <TableCell>
                        <Badge variant={statusVariant(d.review_status)}>
                          {STATUS_LABEL[d.review_status as ReviewStatus] ?? d.review_status}
                        </Badge>
                      </TableCell>
                      <TableCell className="whitespace-nowrap">{when(d.updated_at)}</TableCell>
                      <TableCell className="max-w-56 truncate">{d.review_note || "—"}</TableCell>
                      <TableCell>
                        <Button size="sm" variant="ghost" disabled={opening === d.id} onClick={() => openDocument(d)}>
                          <ExternalLink className="size-3.5" />
                          {opening === d.id ? "Opening…" : "View"}
                        </Button>
                      </TableCell>
                      <TableCell>
                        <ReviewButtons
                          kind="doc"
                          id={d.id}
                          status={d.review_status as ReviewStatus}
                          who={`${d.driverName} · ${DOCUMENT_KIND_LABEL[d.kind] ?? d.kind}`}
                          onPick={setTarget}
                        />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </TabsContent>

        <TabsContent value="vehicles">
          {vehicles.length === 0 ? (
            <Empty>No vehicle paperwork has been submitted yet.</Empty>
          ) : (
            <div className="bg-card overflow-hidden rounded-2xl border">
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead>Driver</TableHead>
                    <TableHead>Registration</TableHead>
                    <TableHead>Engine no.</TableHead>
                    <TableHead>Model</TableHead>
                    <TableHead>Insurance</TableHead>
                    <TableHead>Expires</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Note</TableHead>
                    <TableHead>Review</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {vehicles.map((v) => (
                    <TableRow key={v.id}>
                      <TableCell>
                        {v.driverName}
                        {v.vehicleName ? <span className="text-muted-foreground block text-xs">for {v.vehicleName}</span> : null}
                      </TableCell>
                      <TableCell>{v.registration_number || "—"}</TableCell>
                      <TableCell>{v.engine_number || "—"}</TableCell>
                      <TableCell>{v.model || "—"}</TableCell>
                      <TableCell>{[v.insurer, v.insurance_policy_number].filter(Boolean).join(" · ") || "—"}</TableCell>
                      <TableCell className="whitespace-nowrap">{v.insurance_expiry || "—"}</TableCell>
                      <TableCell>
                        <Badge variant={statusVariant(v.review_status)}>
                          {STATUS_LABEL[v.review_status as ReviewStatus] ?? v.review_status}
                        </Badge>
                      </TableCell>
                      <TableCell className="max-w-56 truncate">{v.review_note || "—"}</TableCell>
                      <TableCell>
                        <ReviewButtons
                          kind="vehicle"
                          id={v.id}
                          status={v.review_status as ReviewStatus}
                          who={`${v.driverName} · vehicle paperwork${v.vehicleName ? ` for ${v.vehicleName}` : ""}`}
                          onPick={setTarget}
                        />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </TabsContent>

        <TabsContent value="profile">
          {profileRequests.length === 0 ? (
            <Empty>No profile change requests.</Empty>
          ) : (
            <div className="bg-card overflow-hidden rounded-2xl border">
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead>Driver</TableHead>
                    <TableHead>Field</TableHead>
                    <TableHead>Current</TableHead>
                    <TableHead>Requested</TableHead>
                    <TableHead>Reason</TableHead>
                    <TableHead>Requested on</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Review</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {profileRequests.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell>{r.driverName}</TableCell>
                      <TableCell className="capitalize">{r.field.replace("_", " ")}</TableCell>
                      <TableCell>{r.current_value || "—"}</TableCell>
                      <TableCell className="font-medium">{r.requested_value}</TableCell>
                      <TableCell className="max-w-48 truncate">{r.reason || "—"}</TableCell>
                      <TableCell className="whitespace-nowrap">{when(r.created_at)}</TableCell>
                      <TableCell>
                        <Badge variant={statusVariant(r.status)} className="capitalize">{r.status}</Badge>
                      </TableCell>
                      <TableCell>
                        {canReview && r.status === "pending" ? (
                          <div className="flex gap-2">
                            <Button size="sm" onClick={() => setTarget({ kind: "profile", id: r.id, decision: "approved", who: `${r.driverName}: ${r.field.replace("_", " ")} → ${r.requested_value}` })}>
                              Approve
                            </Button>
                            <Button size="sm" variant="outline" onClick={() => setTarget({ kind: "profile", id: r.id, decision: "rejected", who: `${r.driverName}: ${r.field.replace("_", " ")} → ${r.requested_value}` })}>
                              Reject
                            </Button>
                          </div>
                        ) : (
                          <span className="text-muted-foreground text-xs">{r.resolution_note || "—"}</span>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </TabsContent>
      </Tabs>

      {dialog ? (
        <ReviewDialog
          key={`${target?.kind}-${target?.id}-${target?.decision}`}
          open
          onOpenChange={(o) => !o && setTarget(null)}
          title={dialog.title}
          description={dialog.description}
          confirmLabel={dialog.confirmLabel}
          destructive={dialog.destructive}
          noteRequired={dialog.required}
          onConfirm={dialog.run}
        />
      ) : null}
    </>
  )
}
