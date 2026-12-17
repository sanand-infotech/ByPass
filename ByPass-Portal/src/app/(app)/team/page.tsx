import type { Metadata } from "next"
import { Crown, Eye, EyeOff, Pencil, PencilLine, Plus, UsersRound } from "lucide-react"

import { TeamMemberAddDialog, TeamMemberEditDialog } from "@/components/team/team-dialogs"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { FEATURES, LEVEL_LABEL, accessRoleLabel, type AccessLevel } from "@/lib/auth/access"
import { requireOwner } from "@/lib/auth/require-feature"
import { getDesktopUsers } from "@/lib/data/desktop-users"
import { twoStepStatus } from "@/lib/data/team-two-step"
import { NoOrgNotice, PageHeader, PageShell } from "@/components/shared/page-header"

export const metadata: Metadata = { title: "Team & Access" }

const SHORT: Record<string, string> = {
  dispatch: "Dispatch",
  passengers: "Passengers",
  drivers: "Drivers",
  vehicles: "Vehicles",
  support: "Support",
  billing: "Billing",
  pay: "Driver pay",
  rules: "Rules",
}

function LevelBadge({ level }: { level: AccessLevel }) {
  if (level === "edit") {
    return (
      <Badge className="gap-1">
        <PencilLine className="size-3" aria-hidden /> Full
      </Badge>
    )
  }
  if (level === "view") {
    return (
      <Badge variant="secondary" className="gap-1">
        <Eye className="size-3" aria-hidden /> View
      </Badge>
    )
  }
  return (
    <Badge variant="outline" className="text-muted-foreground gap-1">
      <EyeOff className="size-3" aria-hidden /> None
    </Badge>
  )
}

export default async function TeamPage() {
  const user = await requireOwner()
  if (!user.orgId) return <NoOrgNotice />

  // The owner is shown in the banner above with full access; only team members are listed and editable.
  const users = (await getDesktopUsers(user.orgId)).filter((u) => u.uuid !== user.uuid)
  const twoStep = await twoStepStatus(users.map((u) => u.uuid))

  return (
    <PageShell>
      <PageHeader
        icon={UsersRound}
        eyebrow="Admin"
        title="Team & Access"
        description={
          <>
            {users.length} team member{users.length === 1 ? "" : "s"}. Choose, feature by feature, whether each person
            has no access, can view only, or has full access.
          </>
        }
        actions={
          <TeamMemberAddDialog
            trigger={
              <Button>
                <Plus className="size-4" />
                Add team member
              </Button>
            }
          />
        }
      />

      <div className="bg-card flex items-center gap-3 rounded-xl border px-4 py-3 text-sm">
        <span className="bg-primary/10 text-primary flex size-9 shrink-0 items-center justify-center rounded-lg">
          <Crown className="size-4" />
        </span>
        <p className="min-w-0">
          <span className="font-medium">{user.name}</span>
          <span className="text-muted-foreground"> · Owner. Full access to every feature, always.</span>
        </p>
      </div>

      {users.length === 0 ? (
        <div className="bg-card/40 text-muted-foreground flex min-h-48 items-center justify-center rounded-xl border border-dashed p-8 text-sm">
          No team members yet. Add one to give a dispatcher or office colleague their own login.
        </div>
      ) : (
        <div className="bg-card overflow-x-auto rounded-xl border shadow-xs">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="w-12" />
                <TableHead>Name</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="whitespace-nowrap">Two-step</TableHead>
                <TableHead>Role</TableHead>
                {FEATURES.map((f) => (
                  <TableHead key={f.id} title={f.label} className="whitespace-nowrap">
                    {SHORT[f.id] ?? f.label}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {users.map((u) => (
                <TableRow key={u.id}>
                  <TableCell>
                    <TeamMemberEditDialog
                      user={u}
                      twoStepOn={twoStep.get(u.uuid)}
                      trigger={
                        <button
                          type="button"
                          className="text-muted-foreground hover:text-foreground"
                          aria-label={`Edit access for ${u.name}`}
                        >
                          <Pencil className="size-4" />
                        </button>
                      }
                    />
                  </TableCell>
                  <TableCell>
                    <p className="font-medium whitespace-nowrap">{u.name}</p>
                    <p className="text-muted-foreground text-xs">{u.email || u.mobile || "—"}</p>
                  </TableCell>
                  <TableCell>
                    <Badge variant={u.isActive ? "secondary" : "destructive"}>{u.isActive ? "Active" : "Disabled"}</Badge>
                  </TableCell>
                  <TableCell>
                    {twoStep.has(u.uuid) ? (
                      <Badge variant={twoStep.get(u.uuid) ? "secondary" : "outline"} className={twoStep.get(u.uuid) ? "" : "text-muted-foreground"}>
                        {twoStep.get(u.uuid) ? "On" : "Off"}
                      </Badge>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">{accessRoleLabel(u.access)}</TableCell>
                  {FEATURES.map((f) => (
                    <TableCell key={f.id} title={`${f.label}: ${LEVEL_LABEL[u.access[f.id]]}`}>
                      <LevelBadge level={u.access[f.id]} />
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </PageShell>
  )
}
