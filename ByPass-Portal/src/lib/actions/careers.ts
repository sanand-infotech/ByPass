"use server"

import { cookies, headers } from "next/headers"
import { z } from "zod"

import { sendCareerApplication } from "@/lib/email/send-career-application"
import { guardPublicForm, sentCookieName, sentCookieOptions } from "@/lib/security/form-guard"

const MAX_RESUME_BYTES = 5 * 1024 * 1024 // 5MB, matching the Flutter app's limit
const ALLOWED_EXTENSIONS = [".pdf", ".doc", ".docx"]

const fieldsSchema = z.object({
  name: z.string().trim().min(1, "Name is required.").max(200),
  email: z.string().trim().toLowerCase().email("Enter a valid email address."),
  phone: z.string().trim().min(1, "Phone number is required.").max(40),
  message: z
    .string()
    .trim()
    .min(1, "Message is required.")
    .max(1500, "Message must be 1500 characters or fewer."),
})

export type CareerFormState = {
  status: "idle" | "success" | "error"
  message?: string
  fieldErrors?: Partial<Record<"name" | "email" | "phone" | "message" | "resume", string>>
  /** This email (or browser) already applied: the form shows that instead of asking again. */
  alreadySent?: boolean
}

const SUCCESS: CareerFormState = {
  status: "success",
  message: "Application submitted successfully! We'll be in touch soon.",
}

export async function submitCareerApplication(
  _prevState: CareerFormState,
  formData: FormData
): Promise<CareerFormState> {
  const parsed = fieldsSchema.safeParse({
    name: formData.get("name"),
    email: formData.get("email"),
    phone: formData.get("phone"),
    message: formData.get("message"),
  })

  if (!parsed.success) {
    const fieldErrors: CareerFormState["fieldErrors"] = {}
    for (const issue of parsed.error.issues) {
      const key = issue.path[0] as keyof NonNullable<CareerFormState["fieldErrors"]>
      fieldErrors[key] = issue.message
    }
    return { status: "error", fieldErrors, message: "Please fix the errors below." }
  }

  // Honeypot: a hidden field people never see. Answer as if it worked and send nothing.
  if (String(formData.get("website") ?? "").trim() !== "") return SUCCESS

  const resume = formData.get("resume")
  if (!(resume instanceof File) || resume.size === 0) {
    return {
      status: "error",
      fieldErrors: { resume: "Please attach your resume." },
    }
  }
  const ext = resume.name.slice(resume.name.lastIndexOf(".")).toLowerCase()
  if (!ALLOWED_EXTENSIONS.includes(ext)) {
    return {
      status: "error",
      fieldErrors: { resume: "Resume must be a PDF, DOC, or DOCX file." },
    }
  }
  if (resume.size > MAX_RESUME_BYTES) {
    return {
      status: "error",
      fieldErrors: { resume: "File size must be less than 5MB." },
    }
  }

  const cookieStore = await cookies()
  const guard = await guardPublicForm({
    form: "career_application",
    email: parsed.data.email,
    headers: await headers(),
    cookies: cookieStore,
    startedAt: formData.get("started_at"),
  })
  if (!guard.ok) {
    if (guard.reason === "bot") return SUCCESS
    return { status: "error", message: guard.message, alreadySent: guard.reason === "duplicate" }
  }

  try {
    const resumeBytes = Buffer.from(await resume.arrayBuffer())
    await sendCareerApplication({
      ...parsed.data,
      resumeFileName: resume.name,
      resumeFileSize: formatFileSize(resume.size),
      resumeBytes,
    })
  } catch (err) {
    console.error("Career application submission failed:", err)
    await guard.cancel()
    return {
      status: "error",
      message: "Failed to submit application. Please try again.",
    }
  }

  cookieStore.set(sentCookieName("career_application"), "1", sentCookieOptions("career_application"))
  return SUCCESS
}

function formatFileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}
