import "server-only"

import { escapeHtml, getTransport } from "@/lib/email/smtp"
import { PASSWORD_MIN } from "@/lib/auth/password-policy"

export type DriverWelcome = {
  to: string
  driverName: string
  orgName: string | null
  temporaryPassword: string
}

/**
 * Emails a new driver their sign-in details. The temporary password only
 * works once in practice: the app makes them choose a new one before they
 * can do anything else. Never log the password.
 */
export async function sendDriverWelcome(w: DriverWelcome): Promise<void> {
  const fromEmail = process.env.SMTP_FROM_EMAIL
  if (!fromEmail) throw new Error("SMTP_FROM_EMAIL is not configured.")

  const org = w.orgName?.trim() || "Urban Route"
  await getTransport().sendMail({
    from: { name: org, address: fromEmail },
    to: { name: w.driverName, address: w.to },
    subject: `Welcome to ${org} - your driver account`,
    text: plainText(w, org),
    html: htmlTemplate(w, org),
  })
}

function appLinks(): { android?: string; ios?: string } {
  return {
    android: process.env.DRIVER_APP_ANDROID_URL?.trim() || undefined,
    ios: process.env.DRIVER_APP_IOS_URL?.trim() || undefined,
  }
}

function plainText(w: DriverWelcome, org: string): string {
  const links = appLinks()
  return [
    `Hi ${w.driverName},`,
    "",
    `Welcome to ${org}! A driver account has been created for you.`,
    "",
    "Sign in to the Urban Captain driver app with:",
    `  Email: ${w.to}`,
    `  Temporary password: ${w.temporaryPassword}`,
    "",
    `When you first sign in you'll be asked to create your own password (at least ${PASSWORD_MIN} characters, with a letter and a number). The temporary password stops working after that.`,
    ...(links.android ? ["", `Android app: ${links.android}`] : []),
    ...(links.ios ? [`iPhone app: ${links.ios}`] : []),
    "",
    "If you weren't expecting this email, contact your dispatcher.",
    "",
    org,
  ].join("\n")
}

function htmlTemplate(w: DriverWelcome, org: string): string {
  const e = escapeHtml
  const links = appLinks()
  const linkRows = [
    links.android ? `<a href="${e(links.android)}">Get the Android app</a>` : "",
    links.ios ? `<a href="${e(links.ios)}">Get the iPhone app</a>` : "",
  ].filter(Boolean)
  return `<!doctype html><html><body style="margin:0;background:#f4f5f7;font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#111">
<table width="100%" cellpadding="0" cellspacing="0" style="padding:24px 0"><tr><td align="center">
<table width="560" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border-radius:12px;padding:32px">
<tr><td>
<h1 style="font-size:22px;margin:0 0 16px">Welcome to ${e(org)}, ${e(w.driverName)}!</h1>
<p style="font-size:15px;line-height:1.5;margin:0 0 16px">A driver account has been created for you. Sign in to the <b>Urban Captain</b> driver app with these details:</p>
<table cellpadding="0" cellspacing="0" style="width:100%;background:#f4f5f7;border-radius:8px;padding:16px;margin:0 0 16px;font-size:15px">
<tr><td style="padding:4px 0;color:#555;width:160px">Email</td><td style="padding:4px 0"><b>${e(w.to)}</b></td></tr>
<tr><td style="padding:4px 0;color:#555">Temporary password</td><td style="padding:4px 0;font-family:Menlo,Consolas,monospace"><b>${e(w.temporaryPassword)}</b></td></tr>
</table>
<p style="font-size:15px;line-height:1.5;margin:0 0 16px">When you first sign in you'll be asked to <b>create your own password</b> (at least ${PASSWORD_MIN} characters, with a letter and a number). The temporary password stops working after that.</p>
${linkRows.length ? `<p style="font-size:15px;margin:0 0 16px">${linkRows.join(" &nbsp;·&nbsp; ")}</p>` : ""}
<p style="font-size:13px;color:#666;margin:24px 0 0">If you weren't expecting this email, contact your dispatcher.</p>
</td></tr></table></td></tr></table></body></html>`
}
