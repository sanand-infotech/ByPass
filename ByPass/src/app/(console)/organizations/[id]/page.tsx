import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"

import { ActionForm, SubmitButton } from "@/components/forms"
import { Badge, ButtonLink, Card, Empty, Field, Input, Notice, PageHeader, Select } from "@/components/ui"
import { dateTime, inr, invoiceStatusLabel, longDate, orgStatusLabel, orgStatusTone, serviceModelLabel } from "@/lib/format"
import { portal, type AuditEntry, type BillingPlan, type Invoice, type OrgDetail, type OrgUser } from "@/lib/portal"
import {
  changeOrganizationStatus,
  eraseOrganization,
  resetUserPassword,
  resetUserTwoStep,
  saveBillingPlan,
  updateOrganization,
} from "../../org-actions"

export const metadata: Metadata = { title: "Organisation" }

const USER_TYPE: Record<string, string> = { desktop: "Portal staff", driver: "Driver", passenger: "Passenger", admin: "Admin" }

const ACTION_LABEL: Record<string, string> = {
  "org.updated": "Details changed",
  "org.disable": "Disabled",
  "org.enable": "Enabled",
  "org.delete": "Deleted",
  "org.restore": "Restored",
  "user.temporary_password": "Temporary password set",
  "user.reset_code_sent": "Reset code emailed",
  "billing.plan_saved": "Billing plan saved",
  "billing.invoice_issued": "Invoice issued",
  "billing.invoice_paid": "Invoice marked paid",
  "billing.invoice_void": "Invoice voided",
  "ticket.replied": "Ticket answered",
  "ticket.close": "Ticket closed",
  "ticket.reopen": "Ticket reopened",
}

function auditDetail(e: AuditEntry): string {
  const d = e.details
  if (e.action === "org.updated") {
    return Object.entries(d)
      .map(([k, v]) => `${k}: ${String((v as { from?: unknown }).from ?? "—")} → ${String((v as { to?: unknown }).to ?? "—")}`)
      .join("; ")
  }
  if (typeof d.reason === "string" && d.reason) return `Reason: ${d.reason}`
  if (typeof d.name === "string") return d.name
  if (typeof d.number === "string") return d.number
  return ""
}

const CHANGED: Record<string, (accounts: number) => string> = {
  disable: (n) => `Disabled. ${n} sign-in${n === 1 ? "" : "s"} blocked.`,
  enable: () => "Enabled. Everyone in this organisation can sign in again.",
  delete: () => "Deleted. Its data is kept; restore it here or from Organisations → Deleted.",
  restore: () => "Restored and active again.",
}

export default async function OrganizationPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ changed?: string; accounts?: string; failed?: string }>
}) {
  const id = Number((await params).id)
  const sp = await searchParams
  const changed = sp.changed && CHANGED[sp.changed] ? CHANGED[sp.changed](Number(sp.accounts) || 0) : null
  const failedAccounts = Number(sp.failed) || 0
  if (!Number.isInteger(id) || id <= 0) notFound()
  const [res, audit, invoices] = await Promise.all([
    portal<{ org: OrgDetail; users: OrgUser[]; plan: BillingPlan }>(`/orgs/${id}`),
    portal<{ items: AuditEntry[] }>(`/orgs/${id}/audit`),
    portal<{ items: Invoice[] }>(`/billing/invoices?orgId=${id}`),
  ])
  if (!res.ok && res.status === 404) notFound()
  if (!res.ok) return <Notice tone="error">{res.error}</Notice>
  const { org, users, plan } = res.data
  const staff = users.filter((u) => u.userType === "desktop")
  const others = users.filter((u) => u.userType !== "desktop")

  return (
    <div className="grid gap-6">
      <PageHeader
        title={org.name}
        description={`Organisation #${org.id} · created ${longDate(org.createdAt)} · ${serviceModelLabel(org.serviceModel)}`}
        actions={
          <>
            <ButtonLink variant="outline" href={`/trips?org=${org.id}`}>Trips</ButtonLink>
            <ButtonLink variant="outline" href={`/tickets?org=${org.id}`}>Tickets</ButtonLink>
            {org.status === "active" ? <ButtonLink href={`/trips/new?org=${org.id}`}>Book a trip</ButtonLink> : null}
          </>
        }
      />

      {changed ? <Notice tone="success">{changed}</Notice> : null}
      {failedAccounts ? (
        <Notice tone="error">
          {failedAccounts} sign-in{failedAccounts === 1 ? "" : "s"} could not be updated in Supabase Auth. To retry, undo the change and make it
          again.
        </Notice>
      ) : null}

      {org.status !== "active" ? (
        <Notice tone="error">
          <strong>{orgStatusLabel(org.status)}</strong> {org.statusChangedAt ? `on ${dateTime(org.statusChangedAt)}` : ""}.{" "}
          Nobody in this organisation can sign in to the portal or the apps.
          {org.statusReason ? ` Reason: ${org.statusReason}` : ""}
        </Notice>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="grid gap-4">
          <h2 className="font-semibold">Details</h2>
          <ActionForm action={updateOrganization}>
            <input type="hidden" name="orgId" value={org.id} />
            <Field label="Name">
              <Input name="name" defaultValue={org.name} required minLength={2} maxLength={120} />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="City">
                <Input name="city" defaultValue={org.city ?? ""} maxLength={80} />
              </Field>
              <Field label="Time zone">
                <Input name="timeZone" defaultValue={org.timeZone ?? "Asia/Kolkata"} maxLength={64} />
              </Field>
            </div>
            <Field label="Service model">
              <Select name="serviceModel" defaultValue={org.serviceModel}>
                <option value="portal_only">Portal only</option>
                <option value="managed">Managed by Sanand</option>
              </Select>
            </Field>
            <div>
              <SubmitButton pendingLabel="Saving…">Save details</SubmitButton>
            </div>
          </ActionForm>
        </Card>

        <Card className="grid content-start gap-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-semibold">Access</h2>
            <Badge tone={orgStatusTone(org.status)}>{orgStatusLabel(org.status)}</Badge>
          </div>
          {org.status === "active" ? (
            <ActionForm action={changeOrganizationStatus}>
              <input type="hidden" name="orgId" value={org.id} />
              <input type="hidden" name="action" value="disable" />
              <p className="text-sm text-muted">
                Disabling blocks every sign-in in this organisation (portal, driver and rider apps) until you enable it again. Nothing is deleted.
              </p>
              <Field label="Reason (shown here only)">
                <Input name="reason" maxLength={500} placeholder="e.g. Unpaid invoice BP-INV-202611-0004" />
              </Field>
              <div>
                <SubmitButton variant="danger" pendingLabel="Disabling…">Disable organisation</SubmitButton>
              </div>
            </ActionForm>
          ) : null}
          {org.status === "disabled" ? (
            <ActionForm action={changeOrganizationStatus}>
              <input type="hidden" name="orgId" value={org.id} />
              <input type="hidden" name="action" value="enable" />
              <p className="text-sm text-muted">Enabling lets everyone in this organisation sign in again.</p>
              <div>
                <SubmitButton pendingLabel="Enabling…">Enable organisation</SubmitButton>
              </div>
            </ActionForm>
          ) : null}
          {org.status !== "deleted" ? (
            <details className="rounded-lg border border-line p-3">
              <summary className="cursor-pointer text-sm font-semibold text-bad">Delete organisation…</summary>
              <ActionForm action={changeOrganizationStatus} className="mt-3">
                <input type="hidden" name="orgId" value={org.id} />
                <input type="hidden" name="action" value="delete" />
                <p className="text-sm text-muted">
                  Hides it from the console and blocks every sign-in. Its trips, people and invoices are kept, and you can restore it from
                  Organisations → Deleted.
                </p>
                <Field label="Reason">
                  <Input name="reason" maxLength={500} placeholder="e.g. Contract ended" />
                </Field>
                <div>
                  <SubmitButton variant="danger" pendingLabel="Deleting…">Delete organisation</SubmitButton>
                </div>
              </ActionForm>
            </details>
          ) : (
            <>
              <ActionForm action={changeOrganizationStatus}>
                <input type="hidden" name="orgId" value={org.id} />
                <input type="hidden" name="action" value="restore" />
                <p className="text-sm text-muted">Restoring makes it active again and lets its people sign in.</p>
                <div>
                  <SubmitButton pendingLabel="Restoring…">Restore organisation</SubmitButton>
                </div>
              </ActionForm>
              <details className="rounded-lg border border-red-200 bg-red-50/40 p-3">
                <summary className="cursor-pointer text-sm font-semibold text-bad">Erase permanently…</summary>
                <ActionForm action={eraseOrganization} className="mt-3">
                  <input type="hidden" name="orgId" value={org.id} />
                  <p className="text-sm">
                    Erases every trip, driver, passenger, vehicle, ticket, payment and invoice of this organisation, and removes all of its sign-ins.
                    <strong> This can&apos;t be undone.</strong>
                  </p>
                  <Field label={`Type the name to confirm: ${org.name}`}>
                    <Input name="confirmName" required autoComplete="off" />
                  </Field>
                  <div>
                    <SubmitButton variant="danger" pendingLabel="Erasing…">Erase everything</SubmitButton>
                  </div>
                </ActionForm>
              </details>
            </>
          )}
        </Card>
      </div>

      <Card className="grid gap-4">
        <div>
          <h2 className="font-semibold">People and passwords</h2>
          <p className="text-sm text-muted">
            A temporary password is shown to you once and the person must change it at their next sign-in. An emailed code lets them
            choose a new password themselves (portal staff and drivers).
          </p>
        </div>
        {[
          { title: "Portal staff", list: staff },
          { title: "Drivers and riders", list: others },
        ].map(({ title, list }) => (
          <div key={title} className="grid gap-2">
            <h3 className="text-sm font-semibold text-muted">{title} ({list.length})</h3>
            {list.length === 0 ? (
              <Empty>None.</Empty>
            ) : (
              <ul className="divide-y divide-line rounded-xl border border-line">
                {list.map((u) => (
                  <li key={u.id} className="grid gap-2 p-3 md:grid-cols-[minmax(0,1fr)_auto] md:items-start">
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-1.5 font-medium">
                        <span className="break-words">{u.name || "No name"}</span>
                        {u.isOwner ? <Badge tone="active">Owner</Badge> : null}
                        <Badge>{USER_TYPE[u.userType ?? ""] ?? "User"}</Badge>
                        {!u.isActive ? <Badge tone="bad">Deactivated</Badge> : null}
                        {u.twoStep ? <Badge tone="done">Two-step on</Badge> : null}
                      </p>
                      <p className="text-sm break-all text-muted">{[u.email, u.mobile].filter(Boolean).join(" · ") || "No contact details"}</p>
                    </div>
                    {u.uuid ? (
                      <div className="flex flex-wrap gap-2 md:justify-end">
                        <ActionForm action={resetUserPassword}>
                          <input type="hidden" name="orgId" value={org.id} />
                          <input type="hidden" name="uuid" value={u.uuid} />
                          <input type="hidden" name="mode" value="temporary" />
                          <SubmitButton variant="outline" pendingLabel="Setting…" className="px-2.5 py-1.5 text-xs">
                            Temporary password
                          </SubmitButton>
                        </ActionForm>
                        {u.email && (u.userType === "desktop" || u.userType === "driver") ? (
                          <ActionForm action={resetUserPassword}>
                            <input type="hidden" name="orgId" value={org.id} />
                            <input type="hidden" name="uuid" value={u.uuid} />
                            <input type="hidden" name="mode" value="email" />
                            <SubmitButton variant="outline" pendingLabel="Sending…" className="px-2.5 py-1.5 text-xs">
                              Email reset code
                            </SubmitButton>
                          </ActionForm>
                        ) : null}
                        {u.twoStep ? (
                          <ActionForm action={resetUserTwoStep}>
                            <input type="hidden" name="orgId" value={org.id} />
                            <input type="hidden" name="uuid" value={u.uuid} />
                            <SubmitButton variant="outline" pendingLabel="Resetting…" className="px-2.5 py-1.5 text-xs">
                              Reset two-step
                            </SubmitButton>
                          </ActionForm>
                        ) : null}
                      </div>
                    ) : (
                      <span className="text-xs text-muted">No sign-in</span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="grid content-start gap-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-semibold">Billing plan</h2>
            {!plan.configured ? <Badge tone="amber">Not set</Badge> : null}
          </div>
          <p className="text-sm text-muted">
            What Sanand charges this organisation each month: the monthly fee, plus the per-trip fee for completed trips beyond the included
            ones, plus GST.
          </p>
          <ActionForm action={saveBillingPlan}>
            <input type="hidden" name="orgId" value={org.id} />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Monthly fee (₹)">
                <Input name="monthlyFee" type="number" min={0} step="0.01" defaultValue={plan.monthlyFee} required />
              </Field>
              <Field label="Per completed trip (₹)">
                <Input name="perTripFee" type="number" min={0} step="0.01" defaultValue={plan.perTripFee} required />
              </Field>
              <Field label="Trips included each month">
                <Input name="includedTrips" type="number" min={0} step="1" defaultValue={plan.includedTrips} required />
              </Field>
              <Field label="GST %">
                <Input name="taxPercent" type="number" min={0} max={100} step="0.01" defaultValue={plan.taxPercent} required />
              </Field>
              <Field label="Payment due after (days)">
                <Input name="paymentTermsDays" type="number" min={0} max={120} step="1" defaultValue={plan.paymentTermsDays} required />
              </Field>
              <Field label="GSTIN">
                <Input name="gstin" defaultValue={plan.gstin ?? ""} maxLength={15} placeholder="27ABCDE1234F1Z5" />
              </Field>
            </div>
            <Field label="Billing email">
              <Input name="billingEmail" type="email" defaultValue={plan.billingEmail ?? ""} />
            </Field>
            <Field label="Billing address">
              <Input name="billingAddress" defaultValue={plan.billingAddress ?? ""} maxLength={500} />
            </Field>
            <Field label="Notes">
              <Input name="notes" defaultValue={plan.notes ?? ""} maxLength={1000} />
            </Field>
            <div>
              <SubmitButton pendingLabel="Saving…">Save billing plan</SubmitButton>
            </div>
          </ActionForm>
        </Card>

        <div className="grid content-start gap-6">
          <Card className="grid gap-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-semibold">Invoices</h2>
              <Link className="text-sm text-primary hover:underline" href="/billing">Billing</Link>
            </div>
            {!invoices.ok ? <Notice tone="error">{invoices.error}</Notice> : null}
            {invoices.ok && invoices.data.items.length === 0 ? <Empty>No invoices yet.</Empty> : null}
            {invoices.ok && invoices.data.items.length > 0 ? (
              <ul className="divide-y divide-line text-sm">
                {invoices.data.items.slice(0, 12).map((i) => (
                  <li key={i.id} className="flex items-center justify-between gap-2 py-2">
                    <Link href={`/billing/invoices/${i.id}`} className="font-mono text-primary hover:underline">
                      {i.number}
                    </Link>
                    <span className="tabular-nums">{inr(i.total)}</span>
                    <Badge tone={i.status === "paid" ? "done" : i.status === "void" ? "neutral" : "amber"}>{invoiceStatusLabel(i.status)}</Badge>
                  </li>
                ))}
              </ul>
            ) : null}
          </Card>

          <Card className="grid gap-3">
            <h2 className="font-semibold">Activity</h2>
            {!audit.ok ? <Notice tone="error">{audit.error}</Notice> : null}
            {audit.ok && audit.data.items.length === 0 ? <Empty>Nothing changed from the console yet.</Empty> : null}
            {audit.ok && audit.data.items.length > 0 ? (
              <ul className="grid gap-2 text-sm">
                {audit.data.items.map((e) => (
                  <li key={e.id} className="grid gap-0.5 border-l-2 border-line pl-3">
                    <span className="font-medium">{ACTION_LABEL[e.action] ?? e.action}</span>
                    {auditDetail(e) ? <span className="break-words text-muted">{auditDetail(e)}</span> : null}
                    <span className="text-xs text-muted">
                      {dateTime(e.createdAt)} · {e.actorEmail ?? "console"}
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
          </Card>
        </div>
      </div>
    </div>
  )
}
