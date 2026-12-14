import type { Metadata } from "next"
import Link from "next/link"

export const metadata: Metadata = {
  title: "Privacy Policy",
  description:
    "How Urbroute collects, uses and protects information in the dispatch portal, the driver app and the passenger app.",
}

// Written from what the portal, the driver apps (Android/iOS) and the passenger app actually collect and which
// services they use. Have counsel review it before store submission, and update it whenever a new data type or
// service provider is added.
const LAST_UPDATED = "December 14, 2026"
const COMPANY = process.env.NEXT_PUBLIC_LEGAL_ENTITY?.trim() || "Urban Route"
const supportEmail = process.env.NEXT_PUBLIC_SUPPORT_EMAIL?.trim() || null

function Section({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section id={id} className="mt-10 scroll-mt-24">
      <h2 className="text-xl font-semibold">{title}</h2>
      <div className="mt-3 space-y-3 leading-relaxed">{children}</div>
    </section>
  )
}

function List({ items }: { items: React.ReactNode[] }) {
  return (
    <ul className="list-disc space-y-1.5 pl-5">
      {items.map((item, i) => (
        <li key={i}>{item}</li>
      ))}
    </ul>
  )
}

export default function PrivacyPage() {
  return (
    <div className="mx-auto max-w-3xl px-4 py-16 md:px-6">
      <h1 className="text-3xl font-bold tracking-tight">Privacy Policy</h1>
      <p className="text-muted-foreground mt-2 text-sm">Last updated: {LAST_UPDATED}</p>

      <p className="mt-6 leading-relaxed">
        Urbroute is software for non-emergency medical transportation (NEMT) and other scheduled passenger
        transport. Transport companies (&ldquo;your office&rdquo;) use the Urbroute dispatch portal to schedule
        trips, and their drivers and passengers use the Urbroute apps. This policy explains what information{" "}
        {COMPANY} (&ldquo;we&rdquo;) processes through the portal at urbroute.com, the Urbroute driver app (Urban
        Captain) and the passenger app, why, who it is shared with, and the choices you have.
      </p>

      <Section id="roles" title="1. Who is responsible">
        <p>
          Your office decides which trips, passengers and drivers are entered into Urbroute and what they are used
          for. For that information we act as a service provider (processor) to your office: we store and process it
          to run the service for them and on their instructions. Questions about trips, your driver record or your
          passenger record are usually best answered by your office.
        </p>
        <p>
          We are responsible for the information we use to run and secure Urbroute itself, such as sign-in records
          and technical logs.
        </p>
      </Section>

      <Section id="collect" title="2. Information we collect">
        <h3 className="font-medium">Drivers</h3>
        <List
          items={[
            "Account and profile: name, email address, phone number, profile photo and sign-in details.",
            "Documents your office requires: driving licence, ID, vehicle registration, insurance and inspection papers, with their numbers, expiry dates and photos, and your office's review of them.",
            "Location: your device's GPS position while the app is open, and in the background only during an active trip or while you are set to Driving. It is used for your live position on the dispatch map, trip routes, mileage, a daily track of where you drove, and pull-out / pull-in records.",
            "Shift records: pull-out and pull-in times, vehicle, odometer readings and where they were recorded.",
            "Trip activity: trips you are assigned, accept, decline or complete, arrival and drop-off times, passenger signatures you collect, no-shows, comments and feedback.",
            "Earnings and payouts: trip pay, settlements and disputes, and the payout method you add (bank account and routing number, or a payment handle such as Zelle or PayPal).",
            "Support: tickets and messages you send, including account-deletion requests.",
            "Device: a push-notification token, app version and the device's operating system.",
          ]}
        />
        <h3 className="mt-4 font-medium">Passengers</h3>
        <List
          items={[
            "Name, phone number, email address and home address.",
            "Trip details: pickup and drop-off addresses, dates, appointment times, return trips, and who pays for the trip (funding source).",
            "Information your office records to provide the ride safely, which may relate to health: mobility needs and equipment (for example a wheelchair), notes for the driver, and member or Medicaid ID numbers.",
            "Signatures given at pickup or drop-off, ride feedback, and the passenger's position relative to the pickup point when they confirm it in the passenger app.",
          ]}
        />
        <h3 className="mt-4 font-medium">Office (portal) users</h3>
        <List
          items={[
            "Name, email address, role and permissions.",
            "Sign-in history, including the time, IP address and approximate location of each sign-in.",
            "Changes you make, such as trip edits, document reviews and payments, so your organisation has an audit trail.",
          ]}
        />
        <h3 className="mt-4 font-medium">Website visitors</h3>
        <p>
          Information you send us through a form (a demo request or a job application), and the technical data any
          web server receives, such as IP address and browser type. We use cookies and similar browser storage only
          to keep you signed in and to remember settings such as the colour theme. We do not use advertising or
          tracking cookies.
        </p>
      </Section>

      <Section id="use" title="3. How we use information">
        <List
          items={[
            "To provide the service: scheduling and dispatching trips, navigation, showing drivers and passengers each other's trip details, recording completed trips, and calculating driver pay and settlements.",
            "To keep people informed: trip notifications, reminders and status updates by push notification, SMS or email, and live ride tracking links your office sends to passengers.",
            "To verify drivers: storing the documents your office reviews and reminding drivers before they expire.",
            "To support you: answering support tickets and handling account requests.",
            "To keep Urbroute secure and working: authentication, preventing misuse, troubleshooting and audit logs.",
            "To meet legal obligations, such as keeping trip and payment records required by law or by a transport contract.",
          ]}
        />
        <p>
          We do not sell personal information, share it for cross-context behavioural advertising, or use it to build
          advertising profiles. The apps contain no advertising or third-party analytics tools.
        </p>
      </Section>

      <Section id="share" title="4. Who we share information with">
        <List
          items={[
            <>
              <span className="font-medium">Your office</span> and the people it authorises, such as dispatchers
              and administrators. A driver&apos;s live location is visible to their office while they are on a trip
              or set to Driving.
            </>,
            <>
              <span className="font-medium">Drivers and passengers on the same trip</span>: a driver sees the
              passenger details needed for the ride; a passenger sees the driver&apos;s name, vehicle and, through a
              tracking link, the driver&apos;s position during that ride.
            </>,
            <>
              <span className="font-medium">Service providers</span> that run parts of Urbroute for us and may use
              the data only to do so: Vercel (hosting of the portal and its APIs), Supabase (database, sign-in and
              file storage), Google Firebase Cloud Messaging and Apple Push Notification service (push
              notifications), Twilio (SMS), our email delivery provider, and Ola Maps, Stadia Maps and OpenStreetMap
              (address search, directions and map images, which receive the addresses or map areas requested).
            </>,
            <>
              <span className="font-medium">Sign-in providers</span>: if you choose to sign in with Google or Apple,
              that provider shares your name and verified email address with us.
            </>,
            <>
              <span className="font-medium">Navigation apps</span>: when a driver taps a navigation button, the
              destination address is opened in the map app on their own device (for example Google Maps), under that
              app&apos;s own privacy policy.
            </>,
            <>
              <span className="font-medium">Authorities and others when required</span>: to comply with law, a court
              order or a valid request from a public authority, to protect the safety of passengers, drivers or the
              public, or as part of a merger or sale of the business (with this policy continuing to apply).
            </>,
          ]}
        />
      </Section>

      <Section id="retention" title="5. How long we keep information">
        <p>
          We keep information for as long as your office uses Urbroute and needs it to run its service, and for as
          long as the law or its transport contracts require (for example trip, billing and payment records). When a
          driver&apos;s account is deleted, the account and the personal details linked to it (name, contact
          details, documents, photos and signature) are deleted; records that must be kept by law are kept only as
          long as required and are no longer linked to an account anyone can sign in to.
        </p>
      </Section>

      <Section id="security" title="6. How we protect information">
        <List
          items={[
            "All connections to Urbroute are encrypted (HTTPS/TLS).",
            "Each organisation's data is separated from every other organisation's at the database level, and people only see what their role allows.",
            "Driver documents are stored privately and opened only through short-lived links.",
            "Full bank account numbers cannot be read back by the app; drivers see a masked version, and only an office's payment administrator can see the full details needed to pay them.",
            "Passwords are handled by our authentication provider and are never stored in plain text.",
          ]}
        />
        <p>No system is completely secure, but we work to protect your information and to fix problems quickly.</p>
      </Section>

      <Section id="choices" title="7. Your choices and rights">
        <List
          items={[
            "Location: you can turn off location access in your device settings. The driver app needs location during trips and while you are Driving to work as intended.",
            "Notifications: you can turn off push notifications in your device settings.",
            "Access and correction: drivers can see their profile, documents, trips, shifts and earnings in the app, and ask their office to correct details from the Account screen.",
            <>
              Deletion: drivers can request deletion in the app under Account &rsaquo; Privacy &rsaquo; Delete
              account, or as described on our{" "}
              <Link className="text-primary underline" href="/account-deletion">
                account deletion page
              </Link>
              .
            </>,
            "Depending on where you live, you may have further rights, such as to know what we hold about you, to receive a copy, or to object to some uses. Contact your office or us as shown below; we will verify your request and respond within the time the law requires. We will not treat you differently for using these rights.",
          ]}
        />
      </Section>

      <Section id="children" title="8. Children">
        <p>
          The Urbroute apps are not directed to children, and drivers and office users must be adults. Information
          about a passenger who is a minor is entered by their office or guardian to arrange their ride, and is used
          only for that purpose.
        </p>
      </Section>

      <Section id="changes" title="9. Changes to this policy">
        <p>
          We will update this page when our practices change and change the date at the top. If a change is
          significant, we will tell you in the app or through your office before it applies.
        </p>
      </Section>

      <Section id="contact" title="10. Contact us">
        <p>
          {supportEmail ? (
            <>
              Email{" "}
              <a className="text-primary underline" href={`mailto:${supportEmail}`}>
                {supportEmail}
              </a>
              . Drivers can also open a support ticket in the app under Account &rsaquo; Support tickets.
            </>
          ) : (
            <>
              Drivers can open a support ticket in the app under Account &rsaquo; Support tickets. Passengers can
              contact the transport company that arranges their rides. Anyone can also reach us through the contact
              form on our{" "}
              <Link className="text-primary underline" href="/#contact">
                home page
              </Link>
              .
            </>
          )}
        </p>
      </Section>
    </div>
  )
}
