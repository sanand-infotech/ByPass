import "server-only"

import nodemailer from "nodemailer"

import { smtpConnection } from "@/lib/email/smtp-config"

// Shared SMTP transport for the public site's forms. Credentials (SMTP_*)
// live only in server environment variables and this module is never
// imported by client code.

export function getTransport() {
  const host = process.env.SMTP_HOST
  const { port, secure } = smtpConnection({
    SMTP_PORT: process.env.SMTP_PORT,
    SMTP_SECURE: process.env.SMTP_SECURE,
  })
  const username = process.env.SMTP_USERNAME
  const password = process.env.SMTP_PASSWORD

  if (!host || !username || !password) {
    throw new Error(
      "SMTP is not configured (SMTP_HOST/SMTP_USERNAME/SMTP_PASSWORD missing)."
    )
  }

  return nodemailer.createTransport({
    host,
    port,
    secure, // 465 = implicit TLS; otherwise STARTTLS (see smtpConnection)
    auth: { user: username, pass: password },
    // Fail fast instead of hanging a serverless function on a bad host/port.
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
  })
}

export function escapeHtml(s: string) {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
}
