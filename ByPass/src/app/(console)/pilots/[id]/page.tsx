import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"

import { ActionForm, SubmitButton } from "@/components/forms"
import { Badge, Card, Field, Input, Notice, PageHeader } from "@/components/ui"
import { dateTime, DOCUMENT_LABEL, longDate, VEHICLE_LABEL, VERIFICATION_LABEL, verificationTone } from "@/lib/format"
import { portal, type PilotDetail, type PilotDocument } from "@/lib/portal"
import { approvePilot, rejectPilot, reviewDocument } from "../../mobility-actions"
import { MobilityHistoryList } from "../../people/history"

export const metadata: Metadata = { title: "Pilot application" }

const DOC_TONE = { pending: "amber", approved: "done", rejected: "bad" } as const
const DOC_STATUS = { pending: "To check", approved: "Approved", rejected: "Rejected" } as const

function DocumentCard({ d, pilotId, reviewing }: { d: PilotDocument; pilotId: string; reviewing: boolean }) {
  return (
    <Card className="grid content-start gap-3 p-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="font-semibold">{DOCUMENT_LABEL[d.kind] ?? d.kind}</p>
          <p className="text-xs text-muted">
            Uploaded {dateTime(d.uploadedAt)}
            {d.expiresOn ? ` · expires ${longDate(d.expiresOn)}` : ""}
          </p>
        </div>
        <Badge tone={DOC_TONE[d.status]}>{DOC_STATUS[d.status]}</Badge>
      </div>
      {d.url ? (
        d.fileType === "image" ? (
          <a href={d.url} target="_blank" rel="noreferrer noopener" className="block overflow-hidden rounded-lg border border-line bg-canvas">
            {/* Signed, short-lived link to a private file: next/image can't cache it, a plain img is right here. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={d.url} alt={DOCUMENT_LABEL[d.kind]} className="max-h-64 w-full object-contain" />
          </a>
        ) : (
          <a href={d.url} target="_blank" rel="noreferrer noopener" className="text-sm font-medium text-primary hover:underline">
            Open PDF (link works for 10 minutes)
          </a>
        )
      ) : (
        <Notice tone="error">The file is missing from storage.</Notice>
      )}
      {d.reviewNote ? <p className="text-sm text-muted">Note: {d.reviewNote}</p> : null}
      {reviewing && d.status !== "approved" ? (
        <ActionForm action={reviewDocument}>
          <input type="hidden" name="pilotId" value={pilotId} />
          <input type="hidden" name="documentId" value={d.id} />
          <Input name="note" maxLength={500} placeholder="What's wrong? (needed to reject)" aria-label="Note for the pilot" />
          <div className="flex flex-wrap gap-2">
            <SubmitButton name="status" value="approved" variant="outline" pendingLabel="Saving…">Looks right</SubmitButton>
            <SubmitButton name="status" value="rejected" variant="danger" pendingLabel="Saving…">Reject</SubmitButton>
          </div>
        </ActionForm>
      ) : null}
    </Card>
  )
}

export default async function PilotPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const res = await portal<PilotDetail>(`/mobility/pilots/${encodeURIComponent(id)}`)
  if (!res.ok && (res.status === 404 || res.status === 400)) notFound()
  if (!res.ok) return <Notice tone="error">{res.error}</Notice>
  const p = res.data
  const reviewing = p.verification === "submitted"
  const v = p.vehicleDetail
  const personal = p.documents.filter((d) => d.vehicleId === null)
  const vehicleDocs = p.documents.filter((d) => d.vehicleId !== null)

  return (
    <div className="grid gap-6">
      <PageHeader
        title={p.name}
        description={`Pilot application · ${p.city ?? "no city"} · joined ${longDate(p.joinedAt)}`}
        actions={<Badge tone={verificationTone(p.verification)}>{VERIFICATION_LABEL[p.verification]}</Badge>}
      />
      {p.accountStatus === "suspended" ? <Notice tone="error">This account is suspended.</Notice> : null}
      {p.verification === "rejected" && p.rejectionReason ? (
        <Notice tone="info">Sent back {p.reviewedAt ? dateTime(p.reviewedAt) : ""}: {p.rejectionReason}</Notice>
      ) : null}
      {p.verification === "draft" ? (
        <Notice tone="info">The pilot hasn&apos;t submitted yet. You can review once they send the application.</Notice>
      ) : null}

      <div className="grid gap-4 md:grid-cols-2">
        <Card className="grid content-start gap-1 text-sm">
          <h2 className="mb-1 font-semibold">Pilot</h2>
          <p><span className="text-muted">Mobile: </span>{p.mobile}</p>
          <p><span className="text-muted">Email: </span>{p.email ?? "—"}</p>
          <p><span className="text-muted">Licence: </span>{p.licenceNumber ?? "—"}{p.licenceExpiry ? `, valid to ${longDate(p.licenceExpiry)}` : ""}</p>
          <p><span className="text-muted">Emergency contact: </span>{p.emergencyName ? `${p.emergencyName}, ${p.emergencyPhone ?? ""}` : "—"}</p>
          <p className="pt-1"><Link className="text-primary hover:underline" href={`/people/${p.id}`}>Account and roles</Link></p>
        </Card>
        <Card className="grid content-start gap-1 text-sm">
          <h2 className="mb-1 font-semibold">Vehicle</h2>
          {v ? (
            <>
              <p className="text-base font-semibold tracking-wide">{v.registration}</p>
              <p>{VEHICLE_LABEL[v.type] ?? v.type} · {v.make} {v.model} · {v.colour}</p>
              <p>{v.seats} {v.seats === 1 ? "seat" : "seats"} · {v.parcelCapable ? "carries parcels" : "no parcels"}</p>
            </>
          ) : (
            <p className="text-muted">Not added yet.</p>
          )}
        </Card>
      </div>

      <section className="grid gap-3" aria-label="Documents">
        <h2 className="text-lg font-semibold">Documents</h2>
        {p.documents.length === 0 ? <p className="text-sm text-muted">Nothing uploaded yet.</p> : null}
        <div className="grid gap-4 md:grid-cols-2">
          {[...personal, ...vehicleDocs].map((d) => (
            <DocumentCard key={d.id} d={d} pilotId={p.id} reviewing={reviewing} />
          ))}
        </div>
      </section>

      {reviewing ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card className="grid content-start gap-3">
            <h2 className="font-semibold">Approve</h2>
            <p className="text-sm text-muted">The pilot, the vehicle and every document still to check become approved. They can go online at once.</p>
            {p.approvalBlocker ? <Notice tone="info">{p.approvalBlocker}</Notice> : null}
            <ActionForm action={approvePilot}>
              <input type="hidden" name="pilotId" value={p.id} />
              <div>
                <SubmitButton pendingLabel="Approving…">Approve pilot</SubmitButton>
              </div>
            </ActionForm>
          </Card>
          <Card className="grid content-start gap-3">
            <h2 className="font-semibold">Send back</h2>
            <ActionForm action={rejectPilot}>
              <input type="hidden" name="pilotId" value={p.id} />
              <Field label="Reason the pilot will see" hint="Say exactly what to fix. Reject the documents above first if they need a new upload.">
                <textarea
                  name="reason"
                  required
                  minLength={3}
                  maxLength={500}
                  rows={3}
                  className="w-full rounded-lg border border-line bg-white px-3 py-2 text-sm focus:border-primary focus:outline-none"
                />
              </Field>
              <div>
                <SubmitButton variant="danger" pendingLabel="Sending…">Send back to pilot</SubmitButton>
              </div>
            </ActionForm>
          </Card>
        </div>
      ) : null}

      <MobilityHistoryList items={p.history} />
    </div>
  )
}
