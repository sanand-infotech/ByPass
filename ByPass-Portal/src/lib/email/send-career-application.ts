import "server-only"

import { escapeHtml, getTransport } from "@/lib/email/smtp"

// Ported from routeme/desktopadmin/lib/services/email/email_service.dart,
// moved server-side: that version ran the SMTP send directly from the
// Flutter web client with credentials baked into the shipped JS bundle.
// Here the credentials (SMTP_*) live only in server environment variables
// and this module is never imported by client code.

export type CareerApplication = {
  name: string
  email: string
  phone: string
  message: string
  resumeFileName: string
  resumeFileSize: string
  resumeBytes: Buffer
}

export async function sendCareerApplication(app: CareerApplication) {
  const fromEmail = process.env.SMTP_FROM_EMAIL
  const hrEmail = process.env.SMTP_HR_EMAIL
  if (!fromEmail || !hrEmail) {
    throw new Error("SMTP_FROM_EMAIL / SMTP_HR_EMAIL are not configured.")
  }

  const transport = getTransport()

  await transport.sendMail({
    from: { name: "Urban Route Careers", address: fromEmail },
    to: hrEmail,
    replyTo: `${app.name} <${app.email}>`,
    subject: `New Job Application - ${app.name}`,
    html: applicationTemplate(app),
    attachments: [{ filename: app.resumeFileName, content: app.resumeBytes }],
  })

  // Best-effort confirmation to the applicant — a failure here shouldn't
  // fail the submission, since the application itself already went through.
  try {
    await transport.sendMail({
      from: { name: "Urban Route Careers", address: fromEmail },
      to: app.email,
      subject: "Application Received - Urban Route",
      html: confirmationTemplate(app.name),
    })
  } catch (err) {
    console.error("Career application confirmation email failed:", err)
  }
}

function applicationTemplate(app: CareerApplication) {
  return `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; background-color: #ffffff;">
      <div style="background: linear-gradient(135deg, #fbb040 0%, #f39c12 100%); padding: 30px; text-align: center;">
        <h1 style="color: white; margin: 0; font-size: 28px; font-weight: bold;">New Job Application</h1>
        <p style="color: white; margin: 10px 0 0 0; opacity: 0.9;">Urban Route Careers Portal</p>
      </div>
      <div style="padding: 30px;">
        <div style="background-color: #f8f9fa; padding: 25px; border-radius: 10px; margin-bottom: 25px; border-left: 4px solid #fbb040;">
          <h2 style="color: #333; margin-top: 0; font-size: 20px;">Applicant Information</h2>
          <table style="width: 100%; border-collapse: collapse;">
            <tr><td style="padding: 8px 0; font-weight: bold; color: #555; width: 100px;">Name:</td><td style="padding: 8px 0; color: #333;">${escapeHtml(app.name)}</td></tr>
            <tr><td style="padding: 8px 0; font-weight: bold; color: #555;">Email:</td><td style="padding: 8px 0; color: #333;">${escapeHtml(app.email)}</td></tr>
            <tr><td style="padding: 8px 0; font-weight: bold; color: #555;">Phone:</td><td style="padding: 8px 0; color: #333;">${escapeHtml(app.phone)}</td></tr>
          </table>
        </div>
        <div style="background-color: #f8f9fa; padding: 25px; border-radius: 10px; margin-bottom: 25px; border-left: 4px solid #28a745;">
          <h2 style="color: #333; margin-top: 0; font-size: 20px;">Cover Letter / Message</h2>
          <div style="background-color: white; padding: 20px; border-radius: 8px; border: 1px solid #e9ecef;">
            <p style="white-space: pre-wrap; line-height: 1.6; color: #333; margin: 0;">${escapeHtml(app.message).replace(/\n/g, "<br>")}</p>
          </div>
        </div>
        <div style="background-color: #e3f2fd; padding: 20px; border-radius: 10px; margin-bottom: 25px; border-left: 4px solid #2196f3;">
          <h2 style="color: #333; margin-top: 0; font-size: 18px;">📎 Resume Attachment</h2>
          <p style="margin: 5px 0;"><strong>File:</strong> ${escapeHtml(app.resumeFileName)}</p>
          <p style="margin: 5px 0;"><strong>Size:</strong> ${escapeHtml(app.resumeFileSize)}</p>
          <p style="font-size: 14px; color: #666; margin: 10px 0 0 0;">The resume file is attached to this email.</p>
        </div>
        <div style="margin-top: 30px; padding-top: 20px; border-top: 2px solid #e9ecef; text-align: center;">
          <p style="font-size: 14px; color: #666; margin: 5px 0;">Application submitted via Urban Route Careers Portal</p>
          <p style="font-size: 12px; color: #999; margin: 5px 0;">Timestamp: ${new Date().toISOString()}</p>
        </div>
      </div>
      <div style="background-color: #f8f9fa; padding: 20px; text-align: center; border-top: 1px solid #e9ecef;">
        <p style="font-size: 12px; color: #666; margin: 0;">© ${new Date().getFullYear()} Urban Route. All rights reserved.</p>
      </div>
    </div>
  `
}

function confirmationTemplate(name: string) {
  return `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; background-color: #ffffff;">
      <div style="background: linear-gradient(135deg, #28a745 0%, #20c997 100%); padding: 30px; text-align: center;">
        <h1 style="color: white; margin: 0; font-size: 28px; font-weight: bold;">Application Received!</h1>
        <p style="color: white; margin: 10px 0 0 0; opacity: 0.9;">Thank you for your interest in Urban Route</p>
      </div>
      <div style="padding: 30px;">
        <h2 style="color: #333; margin-top: 0;">Hi ${escapeHtml(name)},</h2>
        <p style="color: #555; line-height: 1.6; font-size: 16px;">
          Thank you for submitting your application to Urban Route! We've successfully received your resume and cover letter.
        </p>
        <div style="background-color: #f8f9fa; padding: 20px; border-radius: 10px; margin: 25px 0; border-left: 4px solid #28a745;">
          <h3 style="color: #333; margin-top: 0; font-size: 18px;">What happens next?</h3>
          <ul style="color: #555; line-height: 1.6; padding-left: 20px;">
            <li>Our HR team will review your application within 3-5 business days</li>
            <li>If your profile matches our requirements, we'll contact you for an initial interview</li>
            <li>You'll hear from us regardless of the outcome</li>
          </ul>
        </div>
        <p style="color: #555; line-height: 1.6; font-size: 16px;">
          We're excited about the possibility of you joining our team and helping us revolutionize NEMT technology!
        </p>
        <div style="margin-top: 30px; padding: 20px; background-color: #e3f2fd; border-radius: 10px; text-align: center;">
          <p style="color: #333; margin: 0; font-weight: bold;">Questions about your application?</p>
          <p style="color: #666; margin: 5px 0 0 0;">Contact us at careers@urbroute.com</p>
        </div>
      </div>
      <div style="background-color: #f8f9fa; padding: 20px; text-align: center; border-top: 1px solid #e9ecef;">
        <p style="font-size: 14px; color: #333; margin: 0 0 10px 0; font-weight: bold;">Best regards,<br>The Urban Route Team</p>
        <p style="font-size: 12px; color: #666; margin: 0;">© ${new Date().getFullYear()} Urban Route. All rights reserved.</p>
      </div>
    </div>
  `
}
