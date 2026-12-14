import "server-only"

import { resolveAccess, type AccessMap } from "@/lib/auth/access"
import { createClient } from "@/lib/supabase/server"
import { selectWithOptionalColumns } from "@/lib/supabase/optional-columns"

/** A staff (team) member: a console login in desktop + users, with their per-feature access. */
export type DesktopUserItem = {
  id: number
  uuid: string
  name: string
  email: string | null
  mobile: string | null
  clientCode: string | null
  comment: string | null
  isActive: boolean
  access: AccessMap
  /** True once the owner has saved per-feature levels (desktop.access); false = derived from the old switches. */
  accessSaved: boolean
}

type DesktopRow = {
  id: number
  uuid: string | null
  client_code: string | null
  comment: string | null
  full_dispatch: boolean | null
  full_driver: boolean | null
  full_vehicle: boolean | null
  full_passenger: boolean | null
  access?: unknown
}

export async function getDesktopUsers(orgId: number): Promise<DesktopUserItem[]> {
  const supabase = await createClient()

  const { data: desktopRows } = await selectWithOptionalColumns<DesktopRow>(
    (columns) => supabase.from("desktop").select(columns).eq("org_id", orgId).order("id", { ascending: true }),
    ["id", "uuid", "client_code", "comment", "full_dispatch", "full_driver", "full_vehicle", "full_passenger"],
    ["access"]
  )

  if (!desktopRows || desktopRows.length === 0) return []

  const uuids = desktopRows.map((d) => d.uuid).filter((u): u is string => !!u)
  const { data: users } = uuids.length
    ? await supabase
        .from("users")
        .select("uuid, name, email, mobile, is_active")
        .in("uuid", uuids)
    : { data: [] }

  const userByUuid = new Map((users ?? []).map((u) => [u.uuid, u]))

  return desktopRows
    .map((d) => {
      const u = d.uuid ? userByUuid.get(d.uuid) : undefined
      const stored = d.access && typeof d.access === "object" && Object.keys(d.access).length > 0 ? d.access : null
      return {
        id: d.id,
        uuid: d.uuid ?? "",
        name: u?.name || "Unnamed User",
        email: u?.email ?? null,
        mobile: u?.mobile ?? null,
        clientCode: d.client_code,
        comment: d.comment,
        isActive: u?.is_active !== false,
        access: resolveAccess({
          isOwner: false,
          stored,
          legacy: {
            fullDispatch: !!d.full_dispatch,
            fullDriver: !!d.full_driver,
            fullVehicle: !!d.full_vehicle,
            fullPassenger: !!d.full_passenger,
          },
        }),
        accessSaved: !!stored,
      }
    })
    .sort((a, b) => a.name.localeCompare(b.name))
}
