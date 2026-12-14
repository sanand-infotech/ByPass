import type { Metadata } from "next"
import Link from "next/link"

export const metadata: Metadata = {
  title: "Delete your driver account",
  description: "How Urbroute drivers request deletion of their account and personal data.",
}

// Public page for the app stores' account-deletion requirement (Google Play asks for a web URL where users can
// request deletion outside the app). The wording matches the driver apps' "Delete account" screen.
const supportEmail = process.env.NEXT_PUBLIC_SUPPORT_EMAIL?.trim() || null

export default function AccountDeletionPage() {
  return (
    <div className="mx-auto max-w-2xl px-4 py-16 md:px-6">
      <h1 className="text-3xl font-bold tracking-tight">Delete your driver account</h1>
      <p className="text-muted-foreground mt-4">
        Urbroute driver accounts are created and managed by the transport company (your office) you drive for.
        A deletion request goes to your office, which deletes the account.
      </p>

      <section className="mt-10">
        <h2 className="text-xl font-semibold">How to request deletion</h2>
        <ol className="mt-4 list-decimal space-y-3 pl-5">
          <li>
            <span className="font-medium">In the Urbroute driver app:</span> open{" "}
            <span className="font-medium">Account › Privacy › Delete account</span>, read what happens, and send the
            request. You can follow it under <span className="font-medium">Account › Support tickets</span>.
          </li>
          <li>
            <span className="font-medium">Without the app:</span>{" "}
            {supportEmail ? (
              <>
                email{" "}
                <a className="text-primary underline" href={`mailto:${supportEmail}?subject=${encodeURIComponent("Delete my account")}`}>
                  {supportEmail}
                </a>{" "}
                with the subject &ldquo;Delete my account&rdquo;, from the email address you sign in with, or ask your
                dispatcher.
              </>
            ) : (
              <>
                ask your dispatcher or office to delete your account, and give them the email address you sign in
                with.
              </>
            )}
          </li>
        </ol>
      </section>

      <section className="mt-10">
        <h2 className="text-xl font-semibold">What is deleted</h2>
        <p className="mt-3">
          Your driver account and the personal details linked to it: name, contact details, documents, photos and
          signature.
        </p>
      </section>

      <section className="mt-10">
        <h2 className="text-xl font-semibold">What is kept</h2>
        <p className="mt-3">
          Records the company has to keep by law, such as completed trips and payments, are kept for as long as
          required and are no longer linked to an account you can sign in to.
        </p>
      </section>

      <section className="mt-10">
        <h2 className="text-xl font-semibold">After you ask</h2>
        <p className="mt-3">
          You can keep using the app until the office closes the account. The office replies in Support if it needs
          anything from you.
        </p>
      </section>

      <p className="text-muted-foreground mt-12 text-sm">
        See also the <Link className="underline" href="/privacy">privacy policy</Link>.
      </p>
    </div>
  )
}
