import "server-only"

import { PASSWORD_MIN } from "@/lib/auth/password-policy"
import { escapeHtml, getTransport } from "@/lib/email/smtp"

export type TemporaryPasswordEmail = {
  to: string
  name: string | null
  orgName: string | null
  temporaryPassword: string
}

/**
 * Emails a temporary password after "Forgot password". Signing in with it leads straight to choosing a
 * new password; the temporary one stops working after that. Never log the password.
 */
export async function sendTemporaryPasswordEmail(m: TemporaryPasswordEmail): Promise<void> {
  const fromEmail = process.env.SMTP_FROM_EMAIL
  if (!fromEmail) throw new Error("SMTP_FROM_EMAIL is not configured.")

  const org = m.orgName?.trim() || "ByPass"
  await getTransport().sendMail({
    from: { name: org, address: fromEmail },
    to: m.name ? { name: m.name, address: m.to } : m.to,
    subject: `${org} - your temporary password`,
    text: plainText(m),
    html: htmlTemplate(m, org),
  })
}

function whereToSignIn(): string {
  const site = process.env.NEXT_PUBLIC_SITE_URL?.trim().replace(/\/+$/, "")
  return site ? `the portal (${site}/login)` : "the portal"
}

function plainText(m: TemporaryPasswordEmail): string {
  return [
    `Hi ${m.name?.trim() || "there"},`,
    "",
    "Someone asked to reset the password for your account. Here is a temporary password:",
    "",
    `  Email: ${m.to}`,
    `  Temporary password: ${m.temporaryPassword}`,
    "",
    `Sign in to ${whereToSignIn()} with it. You'll then be asked to choose a new password (at least ${PASSWORD_MIN} characters, with a letter and a number), and the temporary one stops working.`,
    "",
    "Your old password no longer works. If you didn't ask for this, sign in with the temporary password and choose a new one, then tell your administrator.",
  ].join("\n")
}

function htmlTemplate(m: TemporaryPasswordEmail, org: string): string {
  const e = escapeHtml
  return `<!doctype html><html><body style="margin:0;background:#f4f5f7;font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#111">
<table width="100%" cellpadding="0" cellspacing="0" style="padding:24px 0"><tr><td align="center">
<table width="560" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border-radius:12px;padding:32px">
<tr><td>
<h1 style="font-size:22px;margin:0 0 16px">Your temporary password</h1>
<p style="font-size:15px;line-height:1.5;margin:0 0 16px">Hi ${e(m.name?.trim() || "there")}, someone asked to reset the password for your ${e(org)} account. Sign in to ${e(whereToSignIn())} with:</p>
<table cellpadding="0" cellspacing="0" style="width:100%;background:#f4f5f7;border-radius:8px;padding:16px;margin:0 0 16px;font-size:15px">
<tr><td style="padding:4px 0;color:#555;width:160px">Email</td><td style="padding:4px 0"><b>${e(m.to)}</b></td></tr>
<tr><td style="padding:4px 0;color:#555">Temporary password</td><td style="padding:4px 0;font-family:Menlo,Consolas,monospace"><b>${e(m.temporaryPassword)}</b></td></tr>
</table>
<p style="font-size:15px;line-height:1.5;margin:0 0 16px">You'll then be asked to <b>choose a new password</b> (at least ${PASSWORD_MIN} characters, with a letter and a number). The temporary one stops working after that.</p>
<p style="font-size:13px;color:#666;margin:24px 0 0">Your old password no longer works. If you didn't ask for this, sign in with the temporary password and choose a new one, then tell your administrator.</p>
</td></tr></table></td></tr></table></body></html>`
}
