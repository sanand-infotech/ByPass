import type { Metadata } from "next"

export const metadata: Metadata = { title: "Terms & Conditions" }

// The original Flutter site's footer linked "Terms & Conditions" to nowhere
// (plain styled text, no route). This stub exists so the footer link isn't
// dead, but it is NOT a real terms of service — that needs to be drafted
// (by counsel, not generated) and swapped in here before launch.
export default function TermsPage() {
  return (
    <div className="mx-auto max-w-2xl px-4 py-16 text-center md:px-6">
      <h1 className="text-2xl font-bold">Terms &amp; Conditions</h1>
      <p className="text-muted-foreground mt-4">
        This page is a placeholder. Urban Route&apos;s terms of service have
        not been published here yet.
      </p>
    </div>
  )
}
