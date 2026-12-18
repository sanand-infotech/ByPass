import "server-only"

import { escapeHtml, getTransport } from "@/lib/email/smtp"

const BRAND = "ByPass"

/** Emails a 6-digit code to get past two-step sign-in without the authenticator app. Never log the code. */
export async function sendMfaEmailCode(m: { to: string; code: string; minutes: number }): Promise<void> {
  const fromEmail = process.env.SMTP_FROM_EMAIL
  if (!fromEmail) throw new Error("SMTP_FROM_EMAIL is not configured.")
  const e = escapeHtml
  await getTransport().sendMail({
    from: { name: BRAND, address: fromEmail },
    to: m.to,
    subject: `${BRAND} - your sign-in code ${m.code}`,
    text: [
      `Your ${BRAND} sign-in code is: ${m.code}`,
      "",
      `It works for ${m.minutes} minutes. Using it removes the authenticator app from your account; you can set it up again afterwards.`,
      "",
      "If you didn't ask for this, someone has your password: change it now and tell your administrator.",
    ].join("\n"),
    html: `<!doctype html><html><body style="margin:0;background:#f4f5f7;font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#111">
<table width="100%" cellpadding="0" cellspacing="0" style="padding:24px 0"><tr><td align="center">
<table width="560" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border-radius:12px;padding:32px"><tr><td>
<h1 style="font-size:22px;margin:0 0 16px">Your sign-in code</h1>
<p style="font-size:15px;line-height:1.5;margin:0 0 16px">Enter this code in ${e(BRAND)} to get in without your authenticator app:</p>
<p style="font-size:32px;letter-spacing:8px;font-family:Menlo,Consolas,monospace;font-weight:700;margin:0 0 16px">${e(m.code)}</p>
<p style="font-size:15px;line-height:1.5;margin:0 0 16px">It works for ${m.minutes} minutes. Using it removes the authenticator app from your account; you can set it up again afterwards.</p>
<p style="font-size:13px;color:#666;margin:24px 0 0">If you didn't ask for this, someone has your password: change it now and tell your administrator.</p>
</td></tr></table></td></tr></table></body></html>`,
  })
}
