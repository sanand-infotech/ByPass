import "server-only"

// Ported from routeme/desktopadmin/lib/services/comunication/twillio.dart.
// The Flutter app shipped Twilio credentials into the web client bundle;
// here they live only on the server and this module is never imported by
// client code.

export type SendSmsResult =
  | { ok: true; sid: string }
  | { ok: false; error: string }

function getTwilioConfig() {
  const accountSid = process.env.TWILLIO_SID
  const authToken = process.env.TWILLIO_AUTH_TOKEN
  const from = process.env.TWILLIO_PHONE

  if (!accountSid || !authToken || !from) {
    throw new Error(
      "Twilio is not configured (TWILLIO_SID, TWILLIO_AUTH_TOKEN, TWILLIO_PHONE missing)."
    )
  }

  return { accountSid, authToken, from }
}

/** Send an SMS via the Twilio REST API. Mirrors TwillioCommunication.sendSms. */
export async function sendSms({
  to,
  body,
}: {
  to: string
  body: string
}): Promise<SendSmsResult> {
  const { accountSid, authToken, from } = getTwilioConfig()

  const url = `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`
  const params = new URLSearchParams()
  params.set("From", from)
  params.set("To", to)
  params.set("Body", body)

  const auth = Buffer.from(`${accountSid}:${authToken}`).toString("base64")

  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Basic ${auth}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: params,
    })

    const json = await res.json().catch(() => ({} as { sid?: string; message?: string; code?: number }))

    if (!res.ok) {
      return { ok: false, error: json.message ?? `Twilio error (${res.status})` }
    }

    return { ok: true, sid: json.sid ?? "" }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Unknown Twilio error" }
  }
}
