import "server-only"

import { escapeHtml, getTransport } from "@/lib/email/smtp"

export type RideEmail = {
  to: string
  name: string
  subject: string
  heading: string
  intro: string
  details: [label: string, value: string][]
  footer?: string
}

/**
 * Shared-ride notices (booking made or cancelled, ride cancelled). Plain facts only: never a pickup code or
 * anyone's contact details. The pickup code lives in the passenger's app.
 */
export async function sendRideEmail(m: RideEmail): Promise<void> {
  const fromEmail = process.env.SMTP_FROM_EMAIL
  if (!fromEmail) throw new Error("SMTP_FROM_EMAIL is not configured.")
  await getTransport().sendMail({
    from: { name: "ByPass", address: fromEmail },
    to: { name: m.name, address: m.to },
    subject: m.subject,
    text: [
      `Hi ${m.name},`,
      "",
      m.intro,
      "",
      ...m.details.map(([k, v]) => `${k}: ${v}`),
      "",
      m.footer ?? "Open the ByPass app for the details.",
      "",
      "ByPass by Sanand",
    ].join("\n"),
    html: html(m),
  })
}

function html(m: RideEmail): string {
  const e = escapeHtml
  const rows = m.details
    .map(([k, v]) => `<tr><td style="padding:4px 12px 4px 0;color:#555;white-space:nowrap">${e(k)}</td><td style="padding:4px 0"><b>${e(v)}</b></td></tr>`)
    .join("")
  return `<!doctype html><html><body style="margin:0;background:#f4f5f7;font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#111">
<table width="100%" cellpadding="0" cellspacing="0" style="padding:24px 0"><tr><td align="center">
<table width="560" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border-radius:12px;padding:32px">
<tr><td>
<h1 style="font-size:22px;margin:0 0 16px">${e(m.heading)}</h1>
<p style="font-size:15px;line-height:1.5;margin:0 0 16px">Hi ${e(m.name)}, ${e(m.intro)}</p>
<table cellpadding="0" cellspacing="0" style="width:100%;background:#f4f5f7;border-radius:8px;padding:16px;margin:0 0 16px;font-size:15px">${rows}</table>
<p style="font-size:14px;color:#444;margin:0">${e(m.footer ?? "Open the ByPass app for the details.")}</p>
<p style="font-size:13px;color:#888;margin:24px 0 0">ByPass by Sanand</p>
</td></tr></table></td></tr></table></body></html>`
}
