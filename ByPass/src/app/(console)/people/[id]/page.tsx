import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"

import { ActionForm, SubmitButton } from "@/components/forms"
import { Badge, Card, Field, Input, Notice, PageHeader } from "@/components/ui"
import { longDate, VERIFICATION_LABEL } from "@/lib/format"
import { portal, type MobilityAccount, type MobilityHistory } from "@/lib/portal"
import { restoreMobilityAccount, suspendMobilityAccount } from "../../mobility-actions"
import { MobilityHistoryList } from "../history"

export const metadata: Metadata = { title: "Pilot or passenger" }

function SuspendForm({ id, role, label }: { id: string; role?: "pilot" | "passenger"; label: string }) {
  return (
    <ActionForm action={suspendMobilityAccount}>
      <input type="hidden" name="pilotId" value={id} />
      {role ? <input type="hidden" name="role" value={role} /> : null}
      <Field label="Reason (the person sees it)">
        <Input name="reason" required minLength={3} maxLength={500} />
      </Field>
      <div>
        <SubmitButton variant="danger" pendingLabel="Suspending…">{label}</SubmitButton>
      </div>
    </ActionForm>
  )
}

function RestoreForm({ id, role, label }: { id: string; role?: "pilot" | "passenger"; label: string }) {
  return (
    <ActionForm action={restoreMobilityAccount}>
      <input type="hidden" name="pilotId" value={id} />
      {role ? <input type="hidden" name="role" value={role} /> : null}
      <div>
        <SubmitButton variant="outline" pendingLabel="Restoring…">{label}</SubmitButton>
      </div>
    </ActionForm>
  )
}

export default async function PersonPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const res = await portal<MobilityAccount & { history: MobilityHistory[] }>(`/mobility/accounts/${encodeURIComponent(id)}`)
  if (!res.ok && (res.status === 404 || res.status === 400)) notFound()
  if (!res.ok) return <Notice tone="error">{res.error}</Notice>
  const a = res.data
  const suspended = a.status === "suspended"

  return (
    <div className="grid gap-6">
      <PageHeader
        title={a.name}
        description={`${a.mobile}${a.email ? ` · ${a.email}` : ""}${a.city ? ` · ${a.city}` : ""} · joined ${longDate(a.createdAt)}`}
        actions={suspended ? <Badge tone="bad">Account suspended</Badge> : <Badge tone="done">Active</Badge>}
      />
      {suspended ? <Notice tone="error">Suspended: {a.suspendedReason ?? "no reason recorded"}. They can sign in but can&apos;t use ByPass.</Notice> : null}

      <section className="grid gap-4 md:grid-cols-2" aria-label="Roles">
        {a.roles.map((r) => (
          <Card key={r.role} className="grid content-start gap-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-semibold">{r.role === "pilot" ? "Pilot" : "Passenger"}</h2>
              <Badge tone={r.status === "active" ? "done" : r.status === "suspended" ? "bad" : "amber"}>{r.status}</Badge>
            </div>
            {r.role === "pilot" ? (
              <p className="text-sm">
                <span className="text-muted">Application: </span>
                {a.pilotVerification ? VERIFICATION_LABEL[a.pilotVerification] : "—"} ·{" "}
                <Link className="text-primary hover:underline" href={`/pilots/${a.id}`}>Open application</Link>
              </p>
            ) : null}
            {r.status === "suspended" ? (
              <>
                <p className="text-sm text-muted">Reason: {r.suspendedReason ?? "—"}</p>
                <RestoreForm id={a.id} role={r.role} label={`Restore ${r.role} role`} />
              </>
            ) : (
              <SuspendForm id={a.id} role={r.role} label={`Suspend ${r.role} role`} />
            )}
          </Card>
        ))}
      </section>

      <Card className="grid content-start gap-3">
        <h2 className="font-semibold">Whole account</h2>
        <p className="text-sm text-muted">Suspending the account stops every role at once and takes a pilot offline.</p>
        {suspended ? <RestoreForm id={a.id} label="Restore account" /> : <SuspendForm id={a.id} label="Suspend account" />}
      </Card>

      <MobilityHistoryList items={a.history} />
    </div>
  )
}
