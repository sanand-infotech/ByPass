import "server-only"

import { escapeHtml, getTransport } from "@/lib/email/smtp"
import type { DemoRequest } from "@/lib/validations/contact"

/**
 * Emails a "Book a demo" request to the team, then a best-effort
 * confirmation to the person who asked. Goes to SMTP_CONTACT_EMAIL, or to
 * SMTP_HR_EMAIL when no separate sales inbox is configured.
 */
export async function sendDemoRequest(req: DemoRequest) {
  const fromEmail = process.env.SMTP_FROM_EMAIL
  const toEmail = process.env.SMTP_CONTACT_EMAIL || process.env.SMTP_HR_EMAIL
  if (!fromEmail || !toEmail) {
    throw new Error("SMTP_FROM_EMAIL / SMTP_CONTACT_EMAIL are not configured.")
  }

  const transport = getTransport()

  await transport.sendMail({
    from: { name: "Urban Route Website", address: fromEmail },
    to: toEmail,
    replyTo: { name: req.name, address: req.email },
    subject: `Demo request - ${req.company} (${req.name})`,
    text: plainText(req),
    html: requestTemplate(req),
  })

  try {
    await transport.sendMail({
      from: { name: "Urban Route", address: fromEmail },
      to: { name: req.name, address: req.email },
      replyTo: toEmail,
      subject: "We've got your demo request - Urban Route",
      html: confirmationTemplate(req.name),
    })
  } catch (err) {
    console.error("Demo request confirmation email failed:", err)
  }
}

function rows(req: DemoRequest): [string, string][] {
  return [
    ["Name", req.name],
    ["Email", req.email],
    ["Company", req.company],
    ["Phone", req.phone ?? "—"],
    ["Fleet size", req.fleetSize ? `${req.fleetSize} vehicles` : "—"],
  ]
}

function plainText(req: DemoRequest) {
  return [
    "New demo request from the website",
    "",
    ...rows(req).map(([k, v]) => `${k}: ${v}`),
    "",
    "Message:",
    req.message ?? "—",
  ].join("\n")
}

function requestTemplate(req: DemoRequest) {
  const table = rows(req)
    .map(
      ([k, v]) =>
        `<tr><td style="padding:8px 0;font-weight:bold;color:#555;width:110px;">${k}:</td><td style="padding:8px 0;color:#222;">${escapeHtml(v)}</td></tr>`
    )
    .join("")
  const message = req.message
    ? escapeHtml(req.message).replace(/\n/g, "<br>")
    : '<span style="color:#888;">No message</span>'

  return `
    <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;background:#fbfaf7;">
      <div style="background:#2a1f44;padding:28px;text-align:center;">
        <h1 style="color:#fff;margin:0;font-size:24px;">New demo request</h1>
        <p style="color:#f7b267;margin:8px 0 0 0;">From the Urban Route website</p>
      </div>
      <div style="padding:28px;">
        <div style="background:#fff;padding:22px;border-radius:12px;border-left:4px solid #f39c4a;">
          <table style="width:100%;border-collapse:collapse;">${table}</table>
        </div>
        <div style="background:#fff;padding:22px;border-radius:12px;margin-top:18px;border-left:4px solid #6a4ce2;">
          <h2 style="margin:0 0 10px 0;font-size:16px;color:#222;">Message</h2>
          <p style="margin:0;line-height:1.6;color:#333;">${message}</p>
        </div>
        <p style="font-size:12px;color:#888;margin-top:22px;text-align:center;">Reply to this email to answer ${escapeHtml(req.name)} directly. Sent ${new Date().toISOString()}</p>
      </div>
    </div>
  `
}

function confirmationTemplate(name: string) {
  return `
    <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;background:#fbfaf7;">
      <div style="background:#2a1f44;padding:28px;text-align:center;">
        <h1 style="color:#fff;margin:0;font-size:24px;">Thanks for reaching out</h1>
      </div>
      <div style="padding:28px;color:#333;line-height:1.6;font-size:15px;">
        <p style="margin-top:0;">Hi ${escapeHtml(name)},</p>
        <p>We've received your demo request. Someone from our team will be in touch shortly to find a time that suits you.</p>
        <p>In the meantime, simply reply to this email if there's anything you'd like us to cover.</p>
        <p style="margin-bottom:0;">Best regards,<br>The Urban Route Team</p>
      </div>
      <div style="padding:16px;text-align:center;border-top:1px solid #eee;">
        <p style="font-size:12px;color:#888;margin:0;">© ${new Date().getFullYear()} Urban Route</p>
      </div>
    </div>
  `
}
