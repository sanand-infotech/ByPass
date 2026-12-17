import type { ReactNode } from "react"

import { ConsoleLogo } from "@/components/brand"

/** The same frame as the sign-in page, with a sign-out link under the card. */
export function MfaShell({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return (
    <main className="grid min-h-dvh place-items-center bg-navy p-4">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex justify-center">
          <ConsoleLogo onDark />
        </div>
        <div className="rounded-2xl bg-white p-6 shadow-xl">
          <h1 className="text-lg font-bold">{title}</h1>
          <p className="mt-1 text-sm text-muted">{description}</p>
          <div className="mt-5">{children}</div>
        </div>
        <form action="/auth/signout" method="post" className="mt-4 text-center">
          <button type="submit" className="text-sm font-medium text-white/80 hover:text-white">
            Sign out
          </button>
        </form>
      </div>
    </main>
  )
}
