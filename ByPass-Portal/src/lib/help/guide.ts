// Content for the public ByPass Guide (/guide). Kept free of imports so the node:test runner can load it.
// Every article describes ByPass's own screens, labels and behaviour; when a screen or label is renamed in the
// portal or the driver app, update the matching article here.

export type GuideAudience = "dispatcher" | "admin" | "driver"

export type GuideCategoryId =
  | "getting-started"
  | "trips"
  | "dispatch"
  | "driver-app"
  | "tracking-reports"
  | "pay"
  | "account"
  | "troubleshooting"

export type GuideBlock =
  | { type: "p"; text: string }
  | { type: "h"; text: string }
  | { type: "steps"; items: string[] }
  | { type: "list"; items: string[] }
  | { type: "tip"; text: string }

export type GuideArticle = {
  slug: string
  title: string
  summary: string
  category: GuideCategoryId
  audience: GuideAudience[]
  keywords: string[]
  body: GuideBlock[]
  related: string[]
}

export type GuideCategory = {
  id: GuideCategoryId
  title: string
  description: string
}

export const GUIDE_CATEGORIES: GuideCategory[] = [
  {
    id: "getting-started",
    title: "Getting started",
    description: "Set up your organization, your team and your first day of trips.",
  },
  {
    id: "trips",
    title: "Trips & booking",
    description: "Book rides, add passengers, import trip lists and handle round trips.",
  },
  {
    id: "dispatch",
    title: "Dispatch",
    description: "Assign drivers and vehicles, manage will calls, no-shows and declined trips.",
  },
  {
    id: "driver-app",
    title: "Driver app",
    description: "How drivers start the day, run trips and keep their paperwork current.",
  },
  {
    id: "tracking-reports",
    title: "Tracking & reports",
    description: "Live map, recorded routes, trip history and reporting.",
  },
  {
    id: "pay",
    title: "Driver pay",
    description: "Pay profiles, pay runs, approvals, payouts and disputes.",
  },
  {
    id: "account",
    title: "Account & security",
    description: "Sign-in, passwords, team access, privacy and account deletion.",
  },
  {
    id: "troubleshooting",
    title: "Troubleshooting",
    description: "Quick fixes for the questions we hear most often.",
  },
]

export const AUDIENCE_LABELS: Record<GuideAudience, string> = {
  dispatcher: "Dispatchers",
  admin: "Admins",
  driver: "Drivers",
}

/** The recommended order for a new organization. Each entry is an article slug. */
export const SETUP_PATH = [
  "set-up-your-organization",
  "invite-your-office-team",
  "add-drivers",
  "add-vehicles",
  "add-passengers",
  "book-a-trip",
  "assign-a-driver",
] as const

/** Articles shown as "Popular" on the guide home page. */
export const POPULAR_ARTICLES = [
  "book-a-trip",
  "import-trips-from-a-spreadsheet",
  "driver-first-sign-in",
  "run-a-trip-in-the-driver-app",
  "run-driver-pay",
  "revenue-and-profit",
  "driver-cannot-sign-in",
] as const

export const GUIDE_ARTICLES: GuideArticle[] = [
  // Getting started
  {
    slug: "set-up-your-organization",
    title: "Set up your organization",
    summary: "Set your organization's name, city and time zone, choose units and currency, and set the dispatch defaults the rest of the portal builds on.",
    category: "getting-started",
    audience: ["admin"],
    keywords: ["setup", "onboarding", "currency", "miles", "kilometers", "units", "settings", "metrics", "time zone", "timezone", "location", "owner", "organization profile"],
    body: [
      {
        type: "p",
        text: "A few organization-wide choices shape how distances, fares and pay show up everywhere in ByPass. Make them before you book trips so every report starts out consistent.",
      },
      {
        type: "steps",
        items: [
          "Sign in to the portal and open Settings from the Admin group in the sidebar.",
          "Under Organization profile, check your organization's name, search for your city, and pick your time zone from the list. Home shows the local time and weather for that city, and trip times, reports and pay periods follow that time zone.",
          "Under your organization's metrics and currency, pick miles or kilometres and your currency (for example USD, EUR, INR or GBP), then save.",
          "Open Payment Settings to choose your payroll cycle and pay-related defaults.",
          "Open Dispatch Rules to set pickup time suggestions, how late pickups, will calls and no-shows are handled, default rates, levels of service and claim identifiers.",
          "Open Contractor Sources and add each funding source you bill (for example a broker, a health plan or private pay).",
        ],
      },
      {
        type: "tip",
        text: "Settings and Dispatch Rules apply to the whole organization. Only the organization owner can change some of them, such as the organization profile, Payment Settings and Team & Access.",
      },
    ],
    related: ["organization-time-zone-and-location", "invite-your-office-team", "set-dispatch-rules"],
  },
  {
    slug: "organization-time-zone-and-location",
    title: "Your organization's time zone and location",
    summary: "Pick your time zone from every zone in the world, and set the city whose time and weather show on Home.",
    category: "getting-started",
    audience: ["admin"],
    keywords: ["time zone", "timezone", "utc", "offset", "daylight saving", "location", "city", "weather", "clock", "organization profile"],
    body: [
      {
        type: "p",
        text: "Your organization has one time zone. Trip dates and pickup times, the Home page's \"today\", reports, Revenue & Profit and pay periods all follow it, so everyone on the team sees the same day whichever computer they use.",
      },
      {
        type: "steps",
        items: [
          "Open Settings. The Organization profile card is shown to the organization owner.",
          "Under Location, type your city and choose Search, then pick the right place from the list. Picking a city also picks its time zone.",
          "Under Time zone, open the list to change it. Search by city (Chicago), zone name (Asia/Kolkata) or offset (+05:30 or utc-5). Each zone shows its offset today, including daylight saving. Use this computer's picks the zone your computer is set to.",
          "Select Save organization.",
        ],
      },
      {
        type: "list",
        items: [
          "Home shows the current time in your time zone, your city, and the weather there: temperature, conditions, today's high and low, and wind.",
          "Temperatures are in °F when your organization uses miles and °C when it uses kilometres (Settings → Metrics & currency).",
          "Weather comes from Open-Meteo, a free weather service. Only your city's position is sent to it, and the weather refreshes about every 15 minutes.",
          "The time zone in Payment Settings is the same setting, so changing it in either place changes both.",
        ],
      },
      {
        type: "tip",
        text: "If Home shows Set your location instead of the weather, no city has been chosen yet. Only the owner can set it.",
      },
    ],
    related: ["set-up-your-organization", "home-page", "run-driver-pay"],
  },
  {
    slug: "home-page",
    title: "Home: your day at a glance",
    summary: "The local time and weather, today's numbers, and what needs attention, when you sign in.",
    category: "getting-started",
    audience: ["dispatcher", "admin"],
    keywords: ["home", "dashboard", "welcome", "clock", "weather", "today", "kpi", "attention", "overview"],
    body: [
      {
        type: "list",
        items: [
          "The welcome card greets you, shows today's date and the current time in your organization's time zone, and the weather in your organization's city.",
          "The row of figures compares today with yesterday: late pickups, completed trips, on-time pickups, miles driven and estimated revenue. Revenue uses each contractor source's billing profile where it has one.",
          "Needs your attention lists trips without a driver, driver documents to review, declined trips and requests from drivers. Each line opens the list behind it.",
          "Further down: next pickups, driver availability, shifts, driver earnings and trip trends.",
        ],
      },
      {
        type: "p",
        text: "Team members only see the shortcuts and figures for features they have access to.",
      },
    ],
    related: ["organization-time-zone-and-location", "revenue-and-profit", "review-driver-documents"],
  },
  {
    slug: "invite-your-office-team",
    title: "Invite your office team",
    summary: "Give dispatchers and other office staff their own portal sign-in, and choose what each person can see and change.",
    category: "getting-started",
    audience: ["admin"],
    keywords: ["users", "staff", "desktop users", "team & access", "invite", "roles", "permissions", "team", "access", "view only", "full access", "no access", "temporary password", "first sign-in"],
    body: [
      {
        type: "p",
        text: "Everyone who works in the portal should have their own sign-in, so the trip history shows who booked, assigned or changed each trip.",
      },
      {
        type: "steps",
        items: [
          "Open Team & Access in the Admin group (the organization owner only).",
          "Choose Add team member and enter the person's name and work email.",
          "Pick the role that matches what they do (Dispatcher, Fleet manager, Intake coordinator, Billing & payroll, Operations lead or Viewer), or set each feature yourself.",
          "Select Add team member, then share the email and temporary password shown. The password is shown only once.",
          "The first time they sign in, the portal asks them to choose their own password before anything else, and the temporary one stops working.",
        ],
      },
      { type: "h", text: "Access levels" },
      {
        type: "list",
        items: [
          "No access: the feature is hidden from their menu and search, and its pages tell them to ask the owner.",
          "View only: they can open the feature and read everything, but the buttons that change things are off.",
          "Full access: they can add, change and remove records in that feature.",
          "Driver pay can be View only at most for team members. Only the owner changes pay profiles, pay runs and payouts.",
        ],
      },
      {
        type: "p",
        text: "The owner always has full access to every feature. Settings shows each team member the access they have and who to ask for more.",
      },
      {
        type: "tip",
        text: "When someone leaves, turn off Can sign in for them straight away rather than sharing their sign-in with a replacement.",
      },
    ],
    related: ["missing-page-or-button", "set-up-your-organization", "change-your-password"],
  },
  {
    slug: "add-drivers",
    title: "Add drivers",
    summary: "Create a driver, send their welcome email and check their paperwork before their first shift.",
    category: "getting-started",
    audience: ["admin", "dispatcher"],
    keywords: ["driver", "onboard", "welcome email", "temporary password", "add driver", "hire"],
    body: [
      {
        type: "steps",
        items: [
          "Open Drivers in the People group and choose Add Driver.",
          "Enter the driver's name, phone and email, and any license details you keep on file.",
          "Save. The driver receives a welcome email with a temporary password and is asked to set their own the first time they sign in to the ByPass driver app.",
          "Assign a payment profile so their trips are paid correctly.",
          "Once they upload documents and vehicle paperwork from the app, review them in Driver Verification.",
        ],
      },
      {
        type: "tip",
        text: "If the welcome email doesn't arrive, check the address on the driver's profile and their spam folder before creating the driver again.",
      },
    ],
    related: ["driver-first-sign-in", "review-driver-documents", "payment-profiles", "add-vehicles"],
  },
  {
    slug: "add-vehicles",
    title: "Add vehicles and assign them",
    summary: "Keep your fleet list current and decide which driver drives which vehicle.",
    category: "getting-started",
    audience: ["admin", "dispatcher"],
    keywords: ["vehicle", "fleet", "van", "registration", "insurance", "assign vehicle", "wheelchair"],
    body: [
      {
        type: "steps",
        items: [
          "Open Vehicles in the People group and choose Add Vehicle.",
          "Enter the vehicle's details, such as plate, make and model, capacity, and the registration and insurance dates you track.",
          "Use Assign driver on the vehicle (or Assign vehicle on a driver) so the driver app shows the right vehicle at pull-out.",
        ],
      },
      {
        type: "p",
        text: "The Vehicles page highlights paperwork that is about to expire, so you can renew it before a vehicle has to come off the road.",
      },
    ],
    related: ["add-drivers", "review-driver-documents", "driver-start-your-day"],
  },
  {
    slug: "add-passengers",
    title: "Add passengers",
    summary: "Save a passenger once, with their addresses and needs, and book them again in a couple of clicks.",
    category: "getting-started",
    audience: ["dispatcher"],
    keywords: ["passenger", "rider", "client", "member", "patient", "add passenger", "mobility"],
    body: [
      {
        type: "steps",
        items: [
          "Open Passengers in the People group and choose Add Passenger.",
          "Enter their name, phone and email, home address, and anything the driver needs to know, such as mobility needs or level of service.",
          "Save, then use Book trip to schedule their first ride straight away.",
        ],
      },
      {
        type: "tip",
        text: "A passenger's phone number and email are also where trip notifications go, so keep them current.",
      },
    ],
    related: ["book-a-trip", "passenger-notifications", "import-trips-from-a-spreadsheet"],
  },

  // Trips & booking
  {
    slug: "book-a-trip",
    title: "Book a trip",
    summary: "Create a one-way or round trip with pickup times, addresses and a funding source.",
    category: "trips",
    audience: ["dispatcher"],
    keywords: ["new trip", "book", "schedule", "create trip", "reservation", "ride", "appointment"],
    body: [
      {
        type: "steps",
        items: [
          "From Schedule or Trips, choose New trip (or Book trip from a passenger's page).",
          "Pick the passenger, or add a new one.",
          "Enter the pickup and drop-off addresses and the pickup or appointment time. Dispatch Rules can suggest a pickup time from the appointment time, or from where your closest driver will be.",
          "Choose the funding source and level of service.",
          "For a round trip, add the return time, or mark the return as a will call if the passenger will phone when ready.",
          "Select Create trip. You can assign a driver now or choose Assign later.",
        ],
      },
      {
        type: "p",
        text: "A round trip is stored as one booking. The return leg uses the same addresses in reverse, so you only type them once.",
      },
    ],
    related: ["round-trips-and-will-calls", "assign-a-driver", "add-passengers", "edit-cancel-or-rebook"],
  },
  {
    slug: "round-trips-and-will-calls",
    title: "Round trips and will calls",
    summary: "Handle return rides when you know the time, and when you don't.",
    category: "trips",
    audience: ["dispatcher"],
    keywords: ["return", "will call", "round trip", "activate", "callback", "return leg"],
    body: [
      {
        type: "p",
        text: "If you know when the passenger will be ready, enter the return time when you book. If you don't, book the return as a will call: it waits on the schedule without a fixed time.",
      },
      {
        type: "steps",
        items: [
          "When the passenger calls, open the trip from Trips or Schedule.",
          "Choose Activate will call. The return leg is scheduled from now, or from the time you enter.",
          "Assign a driver if the return doesn't have one yet.",
        ],
      },
      {
        type: "tip",
        text: "Dispatch Rules control how will calls are timed once activated, so every dispatcher handles them the same way.",
      },
    ],
    related: ["book-a-trip", "set-dispatch-rules", "assign-a-driver"],
  },
  {
    slug: "import-trips-from-a-spreadsheet",
    title: "Import trips from a spreadsheet",
    summary: "Bring in a day's trips or a passenger list from a CSV or Excel file.",
    category: "trips",
    audience: ["dispatcher", "admin"],
    keywords: ["import", "csv", "excel", "xlsx", "upload", "bulk", "broker file", "spreadsheet"],
    body: [
      {
        type: "steps",
        items: [
          "Open Import Trips in the Admin group.",
          "Choose your CSV or Excel (.xlsx) file.",
          "Match the columns in your file to ByPass's fields (passenger, addresses, times, funding source and so on).",
          "Check the preview. Rows with problems are flagged so you can fix them before importing.",
          "Import. Addresses can be geocoded during import so the trips appear on the map.",
        ],
      },
      {
        type: "tip",
        text: "Import a small file first when you start using a new file layout, and check the results on Schedule before importing a full day.",
      },
      {
        type: "p",
        text: "Importing trips needs Full access to Dispatch & trips, and importing passengers needs Full access to Passengers. The owner sets this under Team & Access.",
      },
    ],
    related: ["book-a-trip", "assign-a-driver", "import-rows-rejected"],
  },
  {
    slug: "edit-cancel-or-rebook",
    title: "Edit, cancel or rebook a trip",
    summary: "Change a booking, bring back a cancelled trip, or book the same ride again.",
    category: "trips",
    audience: ["dispatcher"],
    keywords: ["edit trip", "cancel", "uncancel", "bring back", "book again", "repeat", "history"],
    body: [
      {
        type: "p",
        text: "Open any trip to see its details. The actions there depend on the trip's state.",
      },
      {
        type: "list",
        items: [
          "Edit trip: change times, addresses, notes or the funding source.",
          "Cancel: remove the trip from the schedule. If the passenger changes their mind, Bring trip back restores it.",
          "Book again: start a new booking with the same passenger and addresses, for a regular appointment.",
          "History: see who created, assigned and changed the trip, and when.",
        ],
      },
      {
        type: "tip",
        text: "If a driver is already assigned, changes reach the driver app automatically. For changes close to pickup, call the driver too.",
      },
    ],
    related: ["book-a-trip", "assign-a-driver", "no-shows"],
  },
  {
    slug: "funding-sources",
    title: "Funding sources and rates",
    summary: "Record who pays for each trip so billing and reports add up.",
    category: "trips",
    audience: ["admin"],
    keywords: ["contractor", "funding source", "broker", "payer", "insurance", "billing", "rates", "claim"],
    body: [
      {
        type: "p",
        text: "Contractor Sources lists the organizations that pay for trips, such as a broker, a health plan, a facility or private pay. Every trip is tagged with one, so reports can be split by payer.",
      },
      {
        type: "steps",
        items: [
          "Open Contractor Sources in the Admin group and choose Add Source.",
          "Enter the source's name and contact details, then save.",
          "Set your default rates and claim identifiers in Dispatch Rules.",
        ],
      },
      { type: "h", text: "Billing profile per source" },
      {
        type: "p",
        text: "To charge a source the same way for every trip, give it a billing profile: open Payment Profiles, find Contractor source billing and choose Set up next to the source. Set a base fare per leg, a rate per mile or kilometre, any distance the base fare includes, a minimum per leg, and surcharges for wheelchair, stretcher and extra passengers. The examples at the bottom show what a typical trip comes to before you save.",
      },
      {
        type: "list",
        items: [
          "Every trip booked under that source is then priced by the profile, on its invoice, in Revenue & Profit and on Home.",
          "If a trip has its own rates typed in, the profile still wins unless you turn off Use this profile even when a trip has its own rates.",
          "When you mark trips as billed, the amount on the invoice is saved on each trip, so changing the profile later doesn't change invoices already sent.",
        ],
      },
    ],
    related: ["set-dispatch-rules", "revenue-and-profit", "reports"],
  },

  // Dispatch
  {
    slug: "assign-a-driver",
    title: "Assign a driver",
    summary: "Give a trip to a driver and vehicle, or reassign it when plans change.",
    category: "dispatch",
    audience: ["dispatcher"],
    keywords: ["assign", "reassign", "dispatch", "driver", "unassigned", "needs a driver"],
    body: [
      {
        type: "steps",
        items: [
          "Open Schedule or Trips. Trips without a driver are marked Needs a driver.",
          "Open the trip and choose Assign Driver.",
          "Pick a driver. Their assigned vehicle is suggested, and you can change it.",
          "Save. The trip appears in the driver's app, and the driver can accept or decline it.",
        ],
      },
      {
        type: "p",
        text: "Assignment history on the trip shows every assignment and reassignment, so you can see when a trip moved between drivers.",
      },
    ],
    related: ["declined-trips", "open-trips", "book-a-trip"],
  },
  {
    slug: "declined-trips",
    title: "Declined trips",
    summary: "Find trips a driver has turned down and get them covered.",
    category: "dispatch",
    audience: ["dispatcher"],
    keywords: ["declined", "rejected", "turned down", "reassign"],
    body: [
      {
        type: "p",
        text: "When a driver declines a trip in the app, it shows up on Declined Trips in the Dispatch group with the driver and the time they declined.",
      },
      {
        type: "steps",
        items: [
          "Open Declined Trips.",
          "Open the trip and assign another driver, or leave it open so an available driver can claim it from Open trips in the app.",
        ],
      },
    ],
    related: ["assign-a-driver", "open-trips"],
  },
  {
    slug: "no-shows",
    title: "No-shows and late pickups",
    summary: "What happens when the passenger isn't there, and how lateness is tracked.",
    category: "dispatch",
    audience: ["dispatcher", "driver"],
    keywords: ["no show", "no-show", "late", "missed", "absent", "wait time"],
    body: [
      {
        type: "p",
        text: "If the passenger isn't at the pickup, the driver can mark the trip as a no-show from the app. Dispatchers can also record a no-show from the trip in the portal.",
      },
      {
        type: "list",
        items: [
          "Dispatch Rules set how long drivers should wait and when a pickup counts as late.",
          "A no-show stays in the trip's history, so it shows in reports and can be handled in billing.",
          "If it was marked in error, open the trip and correct it.",
        ],
      },
    ],
    related: ["set-dispatch-rules", "run-a-trip-in-the-driver-app", "reports"],
  },
  {
    slug: "set-dispatch-rules",
    title: "Set dispatch rules",
    summary: "Organization defaults for pickup times, lateness, will calls, no-shows and rates.",
    category: "dispatch",
    audience: ["admin"],
    keywords: ["rules", "defaults", "pickup window", "late", "will call", "no show", "level of service", "rates"],
    body: [
      {
        type: "p",
        text: "Dispatch Rules keep everyone working the same way. Each section applies across your organization:",
      },
      {
        type: "list",
        items: [
          "Pickup times: how far ahead of an appointment to suggest the pickup.",
          "Late pickups, will calls and no-shows: thresholds and timings for each.",
          "Default rates: the rates new trips start with.",
          "Levels of service: the service types you offer, such as ambulatory or wheelchair.",
          "Claim identifiers: the reference numbers your payers expect on each trip.",
        ],
      },
      {
        type: "p",
        text: "The owner and team members with Full access to Rules & notifications can change these. Everyone else with access sees them read-only.",
      },
    ],
    related: ["set-up-your-organization", "round-trips-and-will-calls", "no-shows"],
  },
  {
    slug: "passenger-notifications",
    title: "Passenger notifications",
    summary: "Choose which texts and emails passengers get as their trip progresses.",
    category: "dispatch",
    audience: ["admin"],
    keywords: ["sms", "text", "email", "notify", "reminder", "message", "passenger"],
    body: [
      {
        type: "p",
        text: "Passenger Notifications in the Admin group controls the messages passengers receive when a trip is booked, assigned, on the way or cancelled.",
      },
      {
        type: "steps",
        items: [
          "Open Passenger Notifications.",
          "Turn each message on or off, and adjust the wording where offered.",
          "Save. Messages go to the phone number and email on the passenger's profile.",
        ],
      },
      {
        type: "p",
        text: "Changing messages needs Full access to Rules & notifications.",
      },
    ],
    related: ["share-a-tracking-link", "add-passengers", "notifications-not-arriving"],
  },
  {
    slug: "share-a-tracking-link",
    title: "Share a tracking link",
    summary: "Let a passenger, family member or facility follow the ride without signing in.",
    category: "dispatch",
    audience: ["dispatcher"],
    keywords: ["tracking", "eta", "live location", "share", "link", "family", "facility"],
    body: [
      {
        type: "steps",
        items: [
          "Open the trip from Trips or Schedule.",
          "Choose Share tracking link and copy the link.",
          "Send it to whoever is waiting. The page shows where the ride is up to, such as booked, driver assigned, on the way or arrived, and when the driver will pick them up.",
        ],
      },
      {
        type: "tip",
        text: "The link shows only this one trip and can expire after the ride. It doesn't give access to anything else in your account.",
      },
    ],
    related: ["passenger-notifications", "live-map"],
  },

  // Driver app
  {
    slug: "driver-first-sign-in",
    title: "Driver: your first sign-in",
    summary: "Install ByPass, sign in with the temporary password and set your own.",
    category: "driver-app",
    audience: ["driver"],
    keywords: ["install", "download", "login", "temporary password", "first time", "bypass", "app"],
    body: [
      {
        type: "steps",
        items: [
          "Install the ByPass driver app on your phone.",
          "Open the welcome email from your transport company and sign in with that email and the temporary password.",
          "Choose a new password (6 to 18 characters) and confirm it.",
          "Allow location access so dispatch can see where you are while you're on duty.",
        ],
      },
      {
        type: "tip",
        text: "Lost the email? Use Forgot password? on the sign-in screen, or ask your office to check the email address on your profile.",
      },
    ],
    related: ["driver-start-your-day", "driver-cannot-sign-in", "driver-documents"],
  },
  {
    slug: "driver-start-your-day",
    title: "Driver: pull out, breaks and pull in",
    summary: "Start and end your shift so your time, mileage and location are recorded.",
    category: "driver-app",
    audience: ["driver"],
    keywords: ["pull out", "pull in", "shift", "odometer", "break", "start day", "end day", "clock in"],
    body: [
      {
        type: "steps",
        items: [
          "Check the app shows your assigned vehicle. If it says no vehicle is assigned, call dispatch.",
          "Tap Pull out and enter the odometer reading. Your pull-out time and location are recorded.",
          "Take a break with Break. Ending the break records you as back on the road.",
          "At the end of the day, tap Pull in and enter the odometer reading again.",
        ],
      },
      {
        type: "p",
        text: "Your office sees each pull-out, break and pull-in on Track Record, so make sure you record them as they happen.",
      },
    ],
    related: ["run-a-trip-in-the-driver-app", "track-record"],
  },
  {
    slug: "run-a-trip-in-the-driver-app",
    title: "Driver: run a trip",
    summary: "Accept a trip, update each step from pickup to drop-off, and collect a signature.",
    category: "driver-app",
    audience: ["driver"],
    keywords: ["accept", "decline", "start trip", "arrived", "pickup", "drop off", "signature", "complete"],
    body: [
      {
        type: "steps",
        items: [
          "New trips appear in your list. Open one and choose Accept trip, or Decline trip if you can't take it.",
          "When you set off, tap Start trip. The passenger can be told you're on the way.",
          "Tap Arrived at the pickup. Once the passenger is on board, continue to the destination.",
          "At the destination, tap Arrived at Destination, then collect the passenger's signature if your office requires one.",
          "Finish with Drop-off complete.",
        ],
      },
      {
        type: "tip",
        text: "If the passenger isn't there, use Mark no-show rather than cancelling. It records the attempt and your arrival time.",
      },
    ],
    related: ["no-shows", "open-trips", "driver-report-a-problem"],
  },
  {
    slug: "open-trips",
    title: "Open trips: picking up extra work",
    summary: "How unassigned trips reach drivers and how a driver claims one.",
    category: "driver-app",
    audience: ["driver", "dispatcher"],
    keywords: ["open trips", "claim", "extra trips", "unassigned", "pick up work"],
    body: [
      {
        type: "p",
        text: "Trips that have no driver, including trips another driver declined, appear to your drivers as open trips. A driver with time to spare opens Open trips in the app and claims one. It is then assigned to them, and dispatch sees the assignment in the portal like any other.",
      },
      {
        type: "tip",
        text: "Dispatchers can still reassign a claimed trip. The trip's assignment history shows that the driver claimed it.",
      },
    ],
    related: ["assign-a-driver", "declined-trips"],
  },
  {
    slug: "driver-documents",
    title: "Driver: documents and vehicle paperwork",
    summary: "Upload your license and other documents and keep vehicle paperwork up to date.",
    category: "driver-app",
    audience: ["driver"],
    keywords: ["documents", "license", "insurance", "registration", "upload", "photo", "profile change"],
    body: [
      {
        type: "steps",
        items: [
          "Open Documents & vehicle (My Documents) in the app.",
          "Upload or replace a document by taking a photo or choosing a file.",
          "Update your vehicle's paperwork, or request a change to your profile details.",
          "Your office reviews each change. Until it is approved, the current details stay in place.",
        ],
      },
    ],
    related: ["review-driver-documents", "add-vehicles"],
  },
  {
    slug: "review-driver-documents",
    title: "Review driver documents and change requests",
    summary: "Approve or reject the documents, vehicle paperwork and profile changes drivers send.",
    category: "driver-app",
    audience: ["admin", "dispatcher"],
    keywords: ["verification", "approve", "reject", "documents", "change request", "compliance"],
    body: [
      {
        type: "p",
        text: "Driver Verification in the People group collects everything drivers send from the app: new documents, vehicle paperwork and profile change requests. The Home page and the notification bell show how many are waiting.",
      },
      {
        type: "steps",
        items: [
          "Open Driver Verification.",
          "Open an item to compare it with what's on file.",
          "Approve it, or reject it with a note explaining what the driver needs to fix.",
        ],
      },
      {
        type: "p",
        text: "Approving and rejecting needs Full access to Drivers. With View only you can open items but not decide them.",
      },
    ],
    related: ["driver-documents", "add-drivers"],
  },
  {
    slug: "driver-report-a-problem",
    title: "Driver: get help and report a problem",
    summary: "Raise a support ticket about a trip, your pay or the app.",
    category: "driver-app",
    audience: ["driver", "dispatcher"],
    keywords: ["support", "ticket", "help", "report", "problem", "issue", "contact"],
    body: [
      {
        type: "p",
        text: "Drivers can raise a support ticket from the app, either from Support tickets in the account area or with Report a problem on a trip or a payout. Tickets go to your office and appear on Support Tickets in the portal.",
      },
      {
        type: "steps",
        items: [
          "Choose what the problem is about and describe what happened.",
          "Send it. You can follow replies and close the ticket when it's sorted.",
        ],
      },
      {
        type: "tip",
        text: "For anything urgent on the road, such as an accident, breakdown or passenger emergency, call your dispatcher or emergency services first. Tickets are not monitored as an emergency line.",
      },
    ],
    related: ["pay-disputes", "run-a-trip-in-the-driver-app"],
  },

  // Tracking & reports
  {
    slug: "live-map",
    title: "Map Overview",
    summary: "See where your drivers are right now.",
    category: "tracking-reports",
    audience: ["dispatcher"],
    keywords: ["map", "live", "gps", "location", "where", "drivers"],
    body: [
      {
        type: "p",
        text: "Map Overview in the Dispatch group shows each driver's last reported position and whether they are driving, on a break or off duty. Use it to decide who is closest to an urgent pickup, or to answer \"where is my ride?\" calls.",
      },
      {
        type: "tip",
        text: "Positions update while the driver's phone is sharing location with the app. If a driver's position looks old, ask them to open the app.",
      },
    ],
    related: ["track-record", "share-a-tracking-link"],
  },
  {
    slug: "track-record",
    title: "Track Record: a driver's day, or one trip's route",
    summary: "Replay where a driver went, with drives, stops and breaks, or check one trip's recorded route.",
    category: "tracking-reports",
    audience: ["dispatcher", "admin"],
    keywords: ["track record", "history", "route", "replay", "gps", "stops", "breaks", "mileage", "audit"],
    body: [
      {
        type: "steps",
        items: [
          "Open Track Record in the Dispatch group.",
          "Pick a driver and a day to see the timeline: pull-out, each drive, each stop and break with its times, and pull-in.",
          "Or pick a single trip to see the route recorded for it.",
        ],
      },
      {
        type: "p",
        text: "Track Record shows one day at a time, so the timeline stays readable. It's useful for answering mileage questions, disputed pickup times and complaints.",
      },
    ],
    related: ["live-map", "driver-start-your-day", "reports"],
  },
  {
    slug: "reports",
    title: "Trips history and reports",
    summary: "Look back over completed trips and see how your operation is performing.",
    category: "tracking-reports",
    audience: ["admin", "dispatcher"],
    keywords: ["reports", "analysis", "history", "export", "past trips", "performance", "kpi", "date range"],
    body: [
      {
        type: "list",
        items: [
          "Trips History lists past trips for any date range, a page at a time.",
          "Reports Analysis gives totals and trends, such as trips by status, by funding source and by driver.",
          "Every list with dates uses the same date-range picker, and the range is kept in the page link, so you can bookmark or share a view.",
          "Revenue & Profit, in the same Reports group, shows what completed trips earned, driver pay and profit by week, month or year.",
        ],
      },
      {
        type: "p",
        text: "Reports Analysis and Revenue & Profit are part of Billing & revenue access. Invoices that price trips with a source's billing profile show Rate profile on those lines.",
      },
    ],
    related: ["track-record", "funding-sources", "revenue-and-profit"],
  },
  {
    slug: "revenue-and-profit",
    title: "Revenue and profit",
    summary: "See gross revenue, driver pay and profit by week, month or year, or for any dates you choose.",
    category: "tracking-reports",
    audience: ["admin"],
    keywords: ["revenue", "profit", "gross", "margin", "income", "weekly", "monthly", "yearly", "earnings", "money"],
    body: [
      {
        type: "steps",
        items: [
          "Open Revenue & Profit in the Reports group.",
          "Pick a period: Last 30 days, This year, All time, or Custom for any start and end date.",
          "Choose Weekly, Monthly or Yearly to group the chart and the table.",
        ],
      },
      {
        type: "list",
        items: [
          "Gross revenue is what completed trips earned: the source's billing profile where it has one, otherwise the trip's own rates, otherwise the source's rate card or your default rates.",
          "Driver pay is the gross amount of the pay runs for those dates. Profit is revenue minus driver pay; margin is profit as a share of revenue.",
          "If completed trips aren't in a pay run yet, the page says how many. Their driver pay isn't counted until you generate the pay run, so profit reads high until then.",
          "By contractor source shows what each payer brought in and how many of its trips are billed.",
        ],
      },
      {
        type: "tip",
        text: "Team members see this page with Billing & revenue access. Driver pay and profit only show to people who can also view Driver pay.",
      },
    ],
    related: ["funding-sources", "reports", "run-driver-pay"],
  },

  // Driver pay
  {
    slug: "payment-profiles",
    title: "Payment profiles",
    summary: "Decide how each driver is paid: per distance or a share of trip revenue.",
    category: "pay",
    audience: ["admin"],
    keywords: ["pay", "rate", "per mile", "per km", "revenue share", "commission", "profile", "wage"],
    body: [
      {
        type: "p",
        text: "Payment Profiles has two parts. Contractor source billing sets what each source is charged for its trips (see Funding sources and rates). Driver pay profiles, described here, set how drivers are paid.",
      },
      {
        type: "p",
        text: "A driver pay profile says how a driver earns from each trip: a rate per distance, or a percentage of the trip's revenue. You can set a default and override it per driver or per vehicle.",
      },
      {
        type: "steps",
        items: [
          "Open Payment Profiles in the Finance group and choose New Payment Profile.",
          "Pick per-distance or revenue share and enter the rate.",
          "Assign the profile to drivers or vehicles.",
        ],
      },
      {
        type: "p",
        text: "Only the organization owner can change driver pay profiles. Team members can be given View only access to Driver pay.",
      },
    ],
    related: ["run-driver-pay", "funding-sources", "revenue-and-profit"],
  },
  {
    slug: "run-driver-pay",
    title: "Run driver pay",
    summary: "From completed trips to approved pay periods and recorded payouts.",
    category: "pay",
    audience: ["admin"],
    keywords: ["payroll", "payment run", "pay period", "approve", "payout", "adjustment", "settlement"],
    body: [
      {
        type: "p",
        text: "The quickest way is Driver Earnings: it lists every finished trip with the pay already calculated, so you check the trips, add any bonuses and approve the dates in one place (see Check and approve driver earnings).",
      },
      { type: "h", text: "Or with Payment Run" },
      {
        type: "steps",
        items: [
          "Open Payment Run and choose the period. Select Generate Payment Run to calculate pay from the completed trips (and cancelled trips, when the pay profile pays cancellations). Trips still pending or under way are never paid.",
          "Open Payment Reports to review each driver's breakdown.",
          "Use Add Payroll Adjustment for bonuses, deductions or corrections, with a note explaining why.",
          "Approve the period when it's right, then record the payout once the money has been sent.",
        ],
      },
      {
        type: "p",
        text: "Drivers see only approved pay, and only as totals per pay period (earned, paid and still to be paid), not the amount for each trip. A trip already in one pay period is never paid again in another.",
      },
      {
        type: "p",
        text: "Generating, approving and paying runs, adjustments and disputes are done by the organization owner. Team members with View only access to Driver pay can read every report. Revenue & Profit uses these pay runs to work out profit.",
      },
    ],
    related: ["driver-earnings-ledger", "payment-profiles", "pay-disputes", "pay-run-is-empty"],
  },
  {
    slug: "driver-earnings-ledger",
    title: "Check and approve driver earnings",
    summary: "See every finished trip with its calculated pay, check the route driven, add bonuses, approve and download to Excel.",
    category: "pay",
    audience: ["admin"],
    keywords: ["driver earnings", "ledger", "trip ledger", "trip payment", "trip cost", "margin", "bonus", "approve", "excel", "download", "export", "gps distance", "km", "route", "sort"],
    body: [
      {
        type: "p",
        text: "Driver Earnings (Finance group) lists every finished trip in the dates you choose: driver, passenger, pickup and drop-off address, the GPS distance the driver app recorded (in your organisation's unit, km by default), what you're paid for the trip, the pay the app calculated from that distance, the bonus, the total and the status. Trips appear as soon as the driver completes them; you don't need to generate a pay run first.",
      },
      {
        type: "p",
        text: "Trip payment is what your company is paid for the trip: the trip's own expected payment (for example the price imported with the trip), otherwise its funding source's rates, otherwise your default rates. It shows — when no price is known. Compare it with the calculated pay before adding a bonus; the bonus window shows what's left after the driver's pay. Only people with access to Billing & revenue see this column, on screen and in the Excel download.",
      },
      {
        type: "steps",
        items: [
          "Open Driver Earnings and choose the dates (and a driver, if you want just one).",
          "Click any column heading to sort by it; click again to reverse the order.",
          "Click a trip to open its map: the route the driver actually drove, the pickup and drop-off pins, the GPS distance and the calculated pay. Open in Track Record shows the same trip with every timed point.",
          "To add a bonus, click the amount in the Bonus column, enter it with an optional reason and save. The window shows what you're paid for the trip and what's left after the driver's pay. Every bonus starts at 0; set it back to 0 to remove it.",
          "When the dates are right, select Approve these dates. This builds the pay run for exactly those dates with your bonuses and marks it approved.",
          "Select Download Excel to save the trips exactly as sorted on screen, with a total row.",
        ],
      },
      { type: "h", text: "What each status means" },
      {
        type: "list",
        items: [
          "Not approved: calculated, not yet approved. Drivers don't see it.",
          "In a pay run: generated on Payment Run but not approved yet.",
          "Approved: drivers see it in their total.",
          "Paid: the payout has been recorded on Payment Run. Its bonus can no longer be changed.",
          "Not payable: the trip earns nothing yet, usually because no pay profile matches it. Hover the status to see why.",
        ],
      },
      {
        type: "tip",
        text: "If every trip shows Not payable, no pay rates are set up yet. Create a driver pay profile in Payment Profiles first (for example a base fare plus a rate per km).",
      },
      {
        type: "p",
        text: "Drivers see only their approved totals in the app, never the per-trip amounts. Approving the same dates again after more trips finish adds them. Changing pay or bonuses is for the organization owner; team members with View only access to Driver pay can read the ledger and download it.",
      },
    ],
    related: ["run-driver-pay", "payment-profiles", "trip-missing-from-earnings", "track-record"],
  },
  {
    slug: "pay-disputes",
    title: "Pay questions and disputes",
    summary: "How a driver questions a payout and how the office resolves it.",
    category: "pay",
    audience: ["admin", "driver"],
    keywords: ["dispute", "wrong pay", "missing trip", "payout problem", "earnings"],
    body: [
      {
        type: "p",
        text: "A driver who thinks a payout is wrong can use Report a problem with this payout in the app's earnings area. The dispute appears under Payout Disputes in Driver Earnings in the portal.",
      },
      {
        type: "steps",
        items: [
          "Open Driver Earnings and find the dispute.",
          "Find the trip in the trip ledger and click it to see the route the driver drove and the GPS distance.",
          "If pay needs correcting, add a bonus on the trip (or a payroll adjustment on Payment Reports), then reply to and close the dispute.",
        ],
      },
    ],
    related: ["driver-earnings-ledger", "run-driver-pay", "driver-report-a-problem", "track-record"],
  },

  // Account & security
  {
    slug: "change-your-password",
    title: "Change or reset your password",
    summary: "For office users of the portal and for drivers in the app.",
    category: "account",
    audience: ["dispatcher", "admin", "driver"],
    keywords: ["password", "reset", "forgot", "change password", "locked out", "security", "temporary password"],
    body: [
      { type: "h", text: "Portal (office users)" },
      {
        type: "list",
        items: [
          "Signed in: open Settings and change your password in the sign-in section.",
          "Forgotten: choose Forgot password? on the sign-in page and enter your email. We email you a temporary password.",
          "Sign in with the temporary password. The portal then asks you to choose a new password before anything else, and the temporary one stops working.",
        ],
      },
      { type: "h", text: "Driver app" },
      {
        type: "list",
        items: [
          "Use Forgot password? on the sign-in screen and follow the emailed link.",
          "Passwords must be 6 to 18 characters.",
        ],
      },
      {
        type: "tip",
        text: "Portal: the new password needs at least 8 characters, with a letter and a number. As soon as a temporary password is sent, the old password stops working, so use the newest email. Another one can be requested after a minute.",
      },
    ],
    related: ["driver-cannot-sign-in", "invite-your-office-team"],
  },
  {
    slug: "two-step-sign-in",
    title: "Two-step sign-in (authenticator app)",
    summary: "A code from your phone on every sign-in. Required for organization owners.",
    category: "account",
    audience: ["dispatcher", "admin"],
    keywords: ["two-step", "2fa", "mfa", "authenticator", "google authenticator", "code", "security", "lost phone", "otp"],
    body: [
      {
        type: "p",
        text: "With two-step sign-in, signing in to the portal takes your password and a 6-digit code from an authenticator app on your phone (Google Authenticator, Microsoft Authenticator, 1Password and similar). Someone who learns your password still can't get in without your phone.",
      },
      { type: "h", text: "Turn it on" },
      {
        type: "steps",
        items: [
          "Open Settings and, under Security, choose Set up two-step sign-in.",
          "In your authenticator app, add an account and scan the QR code (or type in the key shown under it).",
          "Enter the 6-digit code the app shows. From now on, each sign-in asks for the current code.",
        ],
      },
      {
        type: "tip",
        text: "Organization owners must use two-step sign-in: the first time an owner signs in after this change, the portal asks them to set it up before anything else. Other team members can turn it on or off in Settings. Turning it off, resetting it and changing your password all ask for a current code.",
      },
      { type: "h", text: "Lost or replaced phone" },
      {
        type: "list",
        items: [
          "New phone, old one still working: open Settings → Security, choose Reset authenticator, enter the current code from the old phone, then scan the new QR code.",
          "Can't use your app at sign-in (or in Settings → Reset authenticator)? Choose Get a code by email / Verify by email instead. We email a 6-digit code to your account's address; entering it removes your authenticator app. Owners then set up a new one straight away; others are signed in and can set it up again in Settings.",
          "Lost phone, team members: ask your organization owner. In Team & Access, they open your access and choose Reset two-step sign-in. You can then sign in with your password and set it up again.",
          "Lost phone, owners: contact ByPass support; they can reset it for you.",
        ],
      },
    ],
    related: ["change-your-password", "invite-your-office-team"],
  },
  {
    slug: "delete-a-driver-account",
    title: "Delete a driver account",
    summary: "How drivers ask for their account and personal data to be deleted.",
    category: "account",
    audience: ["driver", "admin"],
    keywords: ["delete account", "remove data", "privacy", "gdpr", "close account"],
    body: [
      {
        type: "p",
        text: "Drivers can ask for their account to be deleted from the app's account area, or by following the steps on our account deletion page. The request goes to the transport company the driver works for, which confirms it and removes the account.",
      },
      {
        type: "p",
        text: "Some trip and pay records may have to be kept for a period to meet legal and payer requirements. Our privacy policy explains what is kept and for how long.",
      },
    ],
    related: ["change-your-password"],
  },

  // Troubleshooting
  {
    slug: "missing-page-or-button",
    title: "A page or button is missing",
    summary: "What No access and View only mean, and how the owner changes them.",
    category: "troubleshooting",
    audience: ["dispatcher", "admin"],
    keywords: ["no access", "view only", "permission", "missing", "can't edit", "greyed out", "locked", "access", "team & access", "desktop users"],
    body: [
      {
        type: "p",
        text: "What you can see and change in the portal is set by your organization's owner, feature by feature, under Team & Access (previously called Desktop Users).",
      },
      {
        type: "list",
        items: [
          "A menu item is missing, or a page says You don't have access to this: that feature is set to No access for you.",
          "You can open a page but the add, edit or save buttons are gone or switched off: that feature is set to View only.",
          "Settings → Organization shows the level you have for each feature and who your owner is.",
        ],
      },
      {
        type: "steps",
        items: [
          "Owner: open Team & Access in the Admin group.",
          "Select the pencil next to the person.",
          "Change the feature to View only or Full access (or pick a role), then select Save access. The change applies the next time they open a page.",
        ],
      },
      {
        type: "tip",
        text: "Driver pay is View only at most for team members; only the owner can change pay.",
      },
    ],
    related: ["invite-your-office-team", "set-up-your-organization"],
  },
  {
    slug: "driver-cannot-sign-in",
    title: "A driver can't sign in",
    summary: "The usual causes, from a mistyped email to an expired temporary password.",
    category: "troubleshooting",
    audience: ["driver", "dispatcher"],
    keywords: ["login", "sign in", "can't log in", "invalid", "password", "locked", "access"],
    body: [
      {
        type: "list",
        items: [
          "Check the email address matches the one on the driver's profile in the portal.",
          "On the first sign-in, use the temporary password from the welcome email exactly as written, then set a new one.",
          "If the password is forgotten, use Forgot password? in the app.",
          "Make sure the phone has a working data connection and the latest version of the app.",
        ],
      },
    ],
    related: ["driver-first-sign-in", "change-your-password"],
  },
  {
    slug: "driver-not-seeing-trips",
    title: "A driver can't see their trips",
    summary: "Check the assignment, the date and the driver's connection.",
    category: "troubleshooting",
    audience: ["driver", "dispatcher"],
    keywords: ["no trips", "missing trips", "empty", "not showing", "refresh"],
    body: [
      {
        type: "list",
        items: [
          "Open the trip in the portal and confirm it's assigned to this driver, not a driver with a similar name.",
          "Check the trip's date. The app focuses on the current day's work.",
          "Ask the driver to pull down to refresh, or to close and reopen the app.",
          "If the trip was declined or cancelled, it won't show in their list.",
        ],
      },
    ],
    related: ["assign-a-driver", "declined-trips"],
  },
  {
    slug: "import-rows-rejected",
    title: "Import rows are flagged or skipped",
    summary: "Fix the common problems in a trip or passenger spreadsheet.",
    category: "troubleshooting",
    audience: ["dispatcher", "admin"],
    keywords: ["import error", "csv", "excel", "invalid", "date format", "address", "skipped"],
    body: [
      {
        type: "list",
        items: [
          "Check every required column is mapped, especially the passenger, pickup address and pickup time.",
          "Use one date and time format throughout the file.",
          "Make sure addresses are complete enough to find, with the street, city and postcode.",
          "Check funding source names match the names in Contractor Sources.",
          "Remove blank rows and total rows at the bottom of the sheet.",
        ],
      },
    ],
    related: ["import-trips-from-a-spreadsheet", "funding-sources"],
  },
  {
    slug: "pay-run-is-empty",
    title: "A payment run has no trips, or too few",
    summary: "Why trips may be missing from a pay calculation.",
    category: "troubleshooting",
    audience: ["admin"],
    keywords: ["payment run empty", "missing trips", "pay", "payable", "period"],
    body: [
      {
        type: "list",
        items: [
          "Only completed trips are included (and cancelled ones when the pay profile pays cancellations). Check that the trips were completed in the app or marked complete in the portal.",
          "Check the period dates cover the trips' dates.",
          "Make sure the driver, or their vehicle, has a payment profile.",
          "A trip already paid in another pay period isn't included again.",
          "A period marked paid or closed can't be generated again. Add a payroll adjustment to a later period instead.",
        ],
      },
    ],
    related: ["run-driver-pay", "payment-profiles"],
  },
  {
    slug: "trip-missing-from-earnings",
    title: "A trip is missing from Driver Earnings, or pays nothing",
    summary: "Why a completed trip isn't listed, shows Not payable, or isn't in the driver's total.",
    category: "troubleshooting",
    audience: ["admin"],
    keywords: ["driver earnings", "missing trip", "not payable", "zero pay", "ledger empty", "not in app", "earnings not showing"],
    body: [
      {
        type: "list",
        items: [
          "Not listed at all: the trip must be completed and have a driver, and its date must be inside the dates chosen at the top. Pending and in-progress trips aren't listed.",
          "Shows Not payable: no driver pay profile matches the trip. Set up pay rates in Payment Profiles; the trip then shows its pay straight away.",
          "Pays less than expected: the pay uses the GPS distance the driver app recorded. Click the trip to see the route; if the phone recorded too little, add a bonus for the difference.",
          "Driver can't see it in the app: drivers only see approved totals. Select Approve these dates.",
        ],
      },
    ],
    related: ["driver-earnings-ledger", "payment-profiles", "pay-run-is-empty"],
  },
  {
    slug: "notifications-not-arriving",
    title: "Passengers aren't getting texts or emails",
    summary: "Check the message settings and the passenger's contact details.",
    category: "troubleshooting",
    audience: ["admin", "dispatcher"],
    keywords: ["sms not sent", "email not received", "notification", "text", "reminder"],
    body: [
      {
        type: "list",
        items: [
          "In Passenger Notifications, check the message for that trip event is turned on.",
          "Check the passenger's phone number and email on their profile.",
          "Ask the passenger to check their spam folder and whether they have blocked texts from unknown numbers.",
        ],
      },
    ],
    related: ["passenger-notifications", "add-passengers"],
  },
]

export function getGuideArticle(slug: string): GuideArticle | undefined {
  return GUIDE_ARTICLES.find((article) => article.slug === slug)
}

export function getGuideCategory(id: GuideCategoryId): GuideCategory | undefined {
  return GUIDE_CATEGORIES.find((category) => category.id === id)
}

export function articlesInCategory(id: GuideCategoryId): GuideArticle[] {
  return GUIDE_ARTICLES.filter((article) => article.category === id)
}

export function articlesForAudience(audience: GuideAudience): GuideArticle[] {
  return GUIDE_ARTICLES.filter((article) => article.audience.includes(audience))
}

function blockText(block: GuideBlock): string {
  return block.type === "steps" || block.type === "list" ? block.items.join(" ") : block.text
}

function normalize(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
}

/**
 * Ranks articles for a free-text query. Every word in the query must appear somewhere in the article; matches in
 * the title and keywords weigh more than matches in the body. An empty query returns no results.
 */
export function searchGuide(query: string, articles: GuideArticle[] = GUIDE_ARTICLES): GuideArticle[] {
  const terms = normalize(query).split(" ").filter(Boolean)
  if (terms.length === 0) return []

  const scored: { article: GuideArticle; score: number; index: number }[] = []
  articles.forEach((article, index) => {
    const title = normalize(article.title)
    const keywords = normalize(article.keywords.join(" "))
    const summary = normalize(article.summary)
    const body = normalize(article.body.map(blockText).join(" "))

    let score = 0
    for (const term of terms) {
      let termScore = 0
      if (title.includes(term)) termScore += 6
      if (keywords.includes(term)) termScore += 4
      if (summary.includes(term)) termScore += 2
      if (body.includes(term)) termScore += 1
      if (termScore === 0) return
      score += termScore
    }
    scored.push({ article, score, index })
  })

  return scored.sort((a, b) => b.score - a.score || a.index - b.index).map((entry) => entry.article)
}
