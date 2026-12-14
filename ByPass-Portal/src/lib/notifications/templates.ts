// Passenger notification templates: events, default wording, {{variable}}
// rendering and SMS length. Pure (no imports) so the unit tests load it.

export type NotificationEvent = "trip_booked" | "driver_assigned" | "driver_on_the_way" | "trip_reminder" | "trip_cancelled"
export type NotificationChannel = "sms" | "email"

export const NOTIFICATION_EVENTS: { event: NotificationEvent; label: string; when: string }[] = [
  { event: "trip_booked", label: "Trip booked", when: "When a trip is booked for the passenger." },
  { event: "driver_assigned", label: "Driver assigned", when: "When a driver is put on the trip." },
  { event: "trip_reminder", label: "Reminder", when: "The day before the trip." },
  { event: "driver_on_the_way", label: "Driver on the way", when: "When the driver starts the trip." },
  { event: "trip_cancelled", label: "Trip cancelled", when: "When the trip is cancelled or marked a no-show." },
]

export const TEMPLATE_VARIABLES: { name: string; label: string; sample: string }[] = [
  { name: "passenger_first_name", label: "Passenger's first name", sample: "Pat" },
  { name: "trip_number", label: "Trip number", sample: "UR-104512" },
  { name: "trip_date", label: "Date", sample: "Mon, Dec 14" },
  { name: "pickup_time", label: "Pickup time", sample: "9:15 AM" },
  { name: "pickup_address", label: "Pickup address", sample: "10 Elm St, Springfield" },
  { name: "dropoff_address", label: "Drop-off address", sample: "2 Clinic Rd, Springfield" },
  { name: "driver_first_name", label: "Driver's first name", sample: "Riley" },
  { name: "vehicle", label: "Vehicle", sample: "Van 12 (E2E-0012)" },
  { name: "org_name", label: "Your organization", sample: "E2E Transit One" },
  { name: "tracking_link", label: "Tracking link", sample: "https://example.com/track/…" },
]

export type TemplateText = { subject: string | null; body: string }

export const DEFAULT_TEMPLATES: Record<NotificationEvent, Record<NotificationChannel, TemplateText>> = {
  trip_booked: {
    sms: { subject: null, body: "{{org_name}}: your ride is booked for {{trip_date}}, pickup at {{pickup_time}} from {{pickup_address}}. Trip {{trip_number}}." },
    email: {
      subject: "Your ride on {{trip_date}} is booked",
      body: "Hi {{passenger_first_name}},\n\nYour ride is booked for {{trip_date}}. We'll pick you up at {{pickup_time}} from {{pickup_address}} and take you to {{dropoff_address}}.\n\nTrip number: {{trip_number}}\n\n{{org_name}}",
    },
  },
  driver_assigned: {
    sms: { subject: null, body: "{{org_name}}: {{driver_first_name}} will pick you up on {{trip_date}} at {{pickup_time}} in {{vehicle}}." },
    email: {
      subject: "Your driver for {{trip_date}}",
      body: "Hi {{passenger_first_name}},\n\n{{driver_first_name}} will pick you up on {{trip_date}} at {{pickup_time}} in {{vehicle}}.\n\n{{org_name}}",
    },
  },
  trip_reminder: {
    sms: { subject: null, body: "Reminder from {{org_name}}: pickup tomorrow at {{pickup_time}} from {{pickup_address}}." },
    email: {
      subject: "Reminder: your ride tomorrow at {{pickup_time}}",
      body: "Hi {{passenger_first_name}},\n\nA reminder that we'll pick you up tomorrow, {{trip_date}}, at {{pickup_time}} from {{pickup_address}}.\n\n{{org_name}}",
    },
  },
  driver_on_the_way: {
    sms: { subject: null, body: "{{driver_first_name}} is on the way in {{vehicle}}. Follow your ride: {{tracking_link}}" },
    email: {
      subject: "Your driver is on the way",
      body: "Hi {{passenger_first_name}},\n\n{{driver_first_name}} is on the way in {{vehicle}}. You can follow your ride here: {{tracking_link}}\n\n{{org_name}}",
    },
  },
  trip_cancelled: {
    sms: { subject: null, body: "{{org_name}}: your ride on {{trip_date}} at {{pickup_time}} has been cancelled. Call us to rebook." },
    email: {
      subject: "Your ride on {{trip_date}} was cancelled",
      body: "Hi {{passenger_first_name}},\n\nYour ride on {{trip_date}} at {{pickup_time}} has been cancelled. Please call us if you need to rebook.\n\n{{org_name}}",
    },
  },
}

const VAR_RE = /\{\{\s*([a-z_]+)\s*\}\}/g

/** Fills {{variables}}; ones without a value become empty text. */
export function renderTemplate(text: string, vars: Record<string, string | null | undefined>): string {
  return text.replace(VAR_RE, (_, name: string) => vars[name] ?? "").replace(/[ \t]{2,}/g, " ")
}

/** Variables used in a template that the app doesn't know (typos). */
export function unknownVariables(text: string): string[] {
  const known = new Set(TEMPLATE_VARIABLES.map((v) => v.name))
  return [...new Set([...text.matchAll(VAR_RE)].map((m) => m[1]))].filter((n) => !known.has(n))
}

export const SAMPLE_VARIABLES: Record<string, string> = Object.fromEntries(TEMPLATE_VARIABLES.map((v) => [v.name, v.sample]))

// GSM-7 basic set plus the extension characters (which count double).
const GSM = "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà"
const GSM_EXT = "^{}\\[~]|€"

/** How many SMS messages a text takes: GSM-7 is 160 (153 per part), anything else 70 (67 per part). */
export function smsSegments(text: string): { segments: number; characters: number; unicode: boolean } {
  let units = 0
  let unicode = false
  for (const ch of text) {
    if (GSM.includes(ch)) units += 1
    else if (GSM_EXT.includes(ch)) units += 2
    else unicode = true
  }
  const characters = unicode ? [...text].length : units
  const single = unicode ? 70 : 160
  const part = unicode ? 67 : 153
  return { segments: characters === 0 ? 0 : characters <= single ? 1 : Math.ceil(characters / part), characters, unicode }
}
