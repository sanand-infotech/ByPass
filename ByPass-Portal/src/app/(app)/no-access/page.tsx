import type { Metadata } from "next"
import Link from "next/link"
import { Lock } from "lucide-react"

import { Button } from "@/components/ui/button"
import { FEATURES } from "@/lib/auth/access"
import { requireCurrentUser } from "@/lib/auth/current-user"
import { getOrgOwnerName } from "@/lib/data/org-profile"

export const metadata: Metadata = { title: "No access" }

export default async function NoAccessPage({ searchParams }: PageProps<"/no-access">) {
  const user = await requireCurrentUser()
  const { feature } = await searchParams
  const id = typeof feature === "string" ? feature : ""
  const label = id === "owner" ? "This page" : FEATURES.find((f) => f.id === id)?.label
  const owner = user.orgId ? await getOrgOwnerName(user.orgId) : null

  return (
    <div className="flex flex-1 items-center justify-center p-8">
      <div className="bg-card flex max-w-md flex-col items-center gap-3 rounded-2xl border p-8 text-center">
        <span className="bg-muted text-muted-foreground flex size-12 items-center justify-center rounded-xl">
          <Lock className="size-6" />
        </span>
        <h1 className="text-lg font-bold">You don&apos;t have access to this</h1>
        <p className="text-muted-foreground text-sm">
          {id === "owner"
            ? "Only the organization owner can open this page."
            : `${label ?? "This feature"} is set to No access for your login.`}{" "}
          {owner ? `Ask ${owner} to change it under Team & Access.` : "Ask your organization owner to change it under Team & Access."}
        </p>
        <Button asChild variant="outline" className="mt-2">
          <Link href="/home">Back to Home</Link>
        </Button>
      </div>
    </div>
  )
}
