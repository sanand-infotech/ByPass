import { ShieldAlert } from "lucide-react"

import { Button } from "@/components/ui/button"
import { signOut } from "@/lib/auth/actions"

const COPY: Record<string, { title: string; body: string }> = {
  "not-desktop": {
    title: "This console is for Urbroute staff",
    body: "This account is a driver or passenger account. Please use the URT Captain or rider app instead, or sign in with a dispatch/admin account.",
  },
  inactive: {
    title: "This account has been deactivated",
    body: "An org admin has deactivated this account. Contact your administrator if you believe this is a mistake.",
  },
  "no-profile": {
    title: "No profile found",
    body: "Your login worked, but there's no matching user profile for this account. Contact your administrator to get set up.",
  },
}

export function AccessDenied({ reason }: { reason: keyof typeof COPY }) {
  const copy = COPY[reason] ?? COPY["no-profile"]

  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 px-4 text-center">
      <div className="bg-destructive/10 text-destructive flex size-12 items-center justify-center rounded-full">
        <ShieldAlert className="size-6" />
      </div>
      <div className="max-w-sm">
        <h1 className="text-lg font-semibold">{copy.title}</h1>
        <p className="text-muted-foreground mt-1 text-sm">{copy.body}</p>
      </div>
      <form action={signOut}>
        <Button type="submit" variant="outline">
          Sign in with another account
        </Button>
      </form>
    </div>
  )
}
