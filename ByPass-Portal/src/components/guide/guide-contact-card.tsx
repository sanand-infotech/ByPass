import Link from "next/link"

export function GuideContactCard() {
  return (
    <section className="bg-muted/50 border-border mt-16 flex flex-col items-start gap-5 rounded-2xl border p-6 md:flex-row md:items-center md:justify-between md:p-8">
      <div>
        <h2 className="text-xl font-bold tracking-tight">Can&apos;t find what you need?</h2>
        <p className="text-muted-foreground mt-1.5 max-w-xl text-sm leading-relaxed">
          Drivers: raise a support ticket from the Urban Captain app, and your office will pick it up. Office teams:
          get in touch with us and we&apos;ll walk you through it.
        </p>
      </div>
      <div className="flex flex-wrap gap-3">
        <Link
          href="/#contact"
          className="bg-primary text-primary-foreground hover:bg-primary/90 inline-flex h-10 items-center rounded-full px-5 text-sm font-semibold transition-colors"
        >
          Contact us
        </Link>
        <Link
          href="/login"
          className="border-border hover:bg-muted inline-flex h-10 items-center rounded-full border px-5 text-sm font-semibold transition-colors"
        >
          Dispatcher login
        </Link>
      </div>
    </section>
  )
}
