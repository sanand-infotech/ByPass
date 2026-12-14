"use client"

import { useActionState, useRef, useState } from "react"
import { useFormStatus } from "react-dom"
import { CloudUpload, FileText, Loader2, Send, X } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import {
  AlreadySentNotice,
  StartedAtField,
  useAlreadySent,
  useMarkSentWhen,
} from "@/components/marketing/form-guard-client"
import { submitCareerApplication, type CareerFormState } from "@/lib/actions/careers"
import { cn } from "@/lib/utils"

const initialState: CareerFormState = { status: "idle" }

function formatFileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function SubmitButton() {
  const { pending } = useFormStatus()
  return (
    <Button type="submit" className="w-full" disabled={pending}>
      {pending ? (
        <>
          <Loader2 className="size-4 animate-spin" />
          Submitting…
        </>
      ) : (
        <>
          <Send className="size-4" />
          Submit Application
        </>
      )}
    </Button>
  )
}

export function CareersForm() {
  const [state, formAction] = useActionState(submitCareerApplication, initialState)
  const [file, setFile] = useState<File | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const formRef = useRef<HTMLFormElement>(null)
  const alreadySent = useAlreadySent("career_application")
  useMarkSentWhen("career_application", state.status === "success" || state.alreadySent === true)

  if (state.status !== "success" && (alreadySent || state.alreadySent)) {
    return (
      <div className="bg-card self-start rounded-2xl border shadow-sm">
        <AlreadySentNotice title="We already have your application">
          <p>
            One application is all we need, and it covers every role. We&apos;ll review it and get back to you.
            To add something, reply to the email we sent you.
          </p>
        </AlreadySentNotice>
      </div>
    )
  }

  if (state.status === "success") {
    return (
      <div className="rounded-xl border p-8 text-center">
        <h3 className="text-lg font-semibold">You&apos;re all set</h3>
        <p className="text-muted-foreground mt-2 text-sm">{state.message}</p>
      </div>
    )
  }

  return (
    <form
      ref={formRef}
      action={(formData) => {
        formAction(formData)
      }}
      className="bg-card grid gap-5 rounded-2xl border p-8 shadow-sm"
    >
      <div className="text-center">
        <h3 className="text-xl font-bold">Apply Now</h3>
        <p className="text-muted-foreground mt-1 text-sm">
          Send us your resume and we&apos;ll get back to you soon.
        </p>
      </div>

      <div className="grid gap-2">
        <Label htmlFor="name">Full Name</Label>
        <Input id="name" name="name" placeholder="Enter your full name" required />
        {state.fieldErrors?.name ? (
          <p className="text-destructive text-sm">{state.fieldErrors.name}</p>
        ) : null}
      </div>

      <div className="grid gap-2">
        <Label htmlFor="email">Email Address</Label>
        <Input id="email" name="email" type="email" placeholder="Enter your email address" required />
        {state.fieldErrors?.email ? (
          <p className="text-destructive text-sm">{state.fieldErrors.email}</p>
        ) : null}
      </div>

      <div className="grid gap-2">
        <Label htmlFor="phone">Phone Number</Label>
        <Input id="phone" name="phone" type="tel" placeholder="Enter your phone number" required />
        {state.fieldErrors?.phone ? (
          <p className="text-destructive text-sm">{state.fieldErrors.phone}</p>
        ) : null}
      </div>

      <div className="grid gap-2">
        <Label>Resume / CV</Label>
        <input
          ref={fileInputRef}
          type="file"
          name="resume"
          accept=".pdf,.doc,.docx"
          required
          className="hidden"
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className={cn(
            "hover:border-primary/50 flex items-center gap-3 rounded-xl border p-4 text-left transition-colors",
            file && "border-primary"
          )}
        >
          {file ? (
            <>
              <span className="bg-primary/10 text-primary flex size-9 shrink-0 items-center justify-center rounded-lg">
                <FileText className="size-4.5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{file.name}</span>
                <span className="text-muted-foreground block text-xs">
                  {formatFileSize(file.size)}
                </span>
              </span>
              <span
                role="button"
                tabIndex={0}
                onClick={(e) => {
                  e.stopPropagation()
                  setFile(null)
                  if (fileInputRef.current) fileInputRef.current.value = ""
                }}
                className="text-muted-foreground hover:text-destructive"
              >
                <X className="size-4" />
              </span>
            </>
          ) : (
            <>
              <CloudUpload className="text-muted-foreground size-5 shrink-0" />
              <span>
                <span className="block text-sm">Upload your resume</span>
                <span className="text-muted-foreground block text-xs">
                  PDF, DOC, DOCX (Max 5MB)
                </span>
              </span>
            </>
          )}
        </button>
        {state.fieldErrors?.resume ? (
          <p className="text-destructive text-sm">{state.fieldErrors.resume}</p>
        ) : null}
      </div>

      <div className="grid gap-2">
        <Label htmlFor="message">Cover Letter / Message</Label>
        <Textarea
          id="message"
          name="message"
          rows={6}
          maxLength={1500}
          placeholder="Tell us about yourself and why you'd like to join our team…"
          required
        />
        {state.fieldErrors?.message ? (
          <p className="text-destructive text-sm">{state.fieldErrors.message}</p>
        ) : null}
      </div>

      {state.status === "error" && state.message ? (
        <p className="bg-destructive/10 text-destructive rounded-md px-3 py-2 text-sm">
          {state.message}
        </p>
      ) : null}

      <StartedAtField />
      {/* Honeypot: hidden from people and screen readers, bots tend to fill it. */}
      <div aria-hidden="true" className="absolute -left-[9999px] size-px overflow-hidden">
        <label htmlFor="careers-website">Website</label>
        <input id="careers-website" name="website" type="text" tabIndex={-1} autoComplete="off" defaultValue="" />
      </div>

      <SubmitButton />
    </form>
  )
}
