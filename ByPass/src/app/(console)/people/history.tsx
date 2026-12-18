import { Card } from "@/components/ui"
import { dateTime } from "@/lib/format"
import type { MobilityHistory } from "@/lib/portal"

const ACTION: Record<string, string> = {
  onboard: "Signed up",
  add_role: "Added a role",
  pilot_submit: "Sent the pilot application",
  pilot_approve: "Pilot approved",
  pilot_reject: "Pilot application sent back",
  role_status: "Role status changed",
  account_status: "Account status changed",
}

function detail(h: MobilityHistory): string {
  const d = h.detail
  const parts = [d.role, d.status, d.reason].filter((x) => typeof x === "string" && x)
  if (Array.isArray(d.roles)) parts.unshift(d.roles.join(", "))
  return parts.join(" · ")
}

/** The latest changes to a pilot or passenger account, from mobility.audit_log. */
export function MobilityHistoryList({ items }: { items: MobilityHistory[] }) {
  if (!items.length) return null
  return (
    <Card className="grid gap-2">
      <h2 className="font-semibold">History</h2>
      <ul className="grid gap-1.5 text-sm">
        {items.map((h) => (
          <li key={h.id} className="flex flex-wrap gap-x-2">
            <span className="text-muted tabular-nums">{dateTime(h.at)}</span>
            <span className="font-medium">{ACTION[h.action] ?? h.action}</span>
            {detail(h) ? <span className="text-muted">{detail(h)}</span> : null}
            {h.actorKind === "admin" ? <span className="text-xs text-muted">(Super Admin)</span> : null}
          </li>
        ))}
      </ul>
    </Card>
  )
}
