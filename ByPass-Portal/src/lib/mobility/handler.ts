import "server-only"

import type { NextRequest } from "next/server"
import type { z } from "zod"

import { apiError } from "@/lib/api/response"
import { firstIssue } from "@/lib/mobility/rules"
import { authenticateMobilityRequest, mobilityDbError, type MobilityCtx } from "@/lib/mobility/server"

/**
 * Signs the caller in and runs the handler. A database error thrown by a helper (rides-server reads) becomes
 * the usual API error; anything else is logged and answered with a plain 500.
 */
export async function mobilityRoute(req: NextRequest, fn: (ctx: MobilityCtx) => Promise<Response>): Promise<Response> {
  const auth = await authenticateMobilityRequest(req)
  if ("response" in auth) return auth.response
  try {
    return await fn(auth.ctx)
  } catch (e) {
    if (e && typeof e === "object" && "code" in e && "message" in e) return mobilityDbError(e as { code: string; message: string })
    console.error("[mobility]", req.nextUrl.pathname, e instanceof Error ? e.message : e)
    return apiError("Something went wrong. Try again.", 500)
  }
}

/** The JSON body checked against a schema, or a 422 saying what's wrong. */
export async function readBody<S extends z.ZodTypeAny>(req: NextRequest, schema: S): Promise<{ data: z.infer<S> } | { response: Response }> {
  const parsed = schema.safeParse(await req.json().catch(() => ({})))
  if (!parsed.success) return { response: apiError(firstIssue(parsed.error), 422, "invalid_input") }
  return { data: parsed.data }
}

/** A positive integer id from the URL, or null. */
export function idParam(raw: string): number | null {
  if (!/^\d{1,15}$/.test(raw)) return null
  const n = Number(raw)
  return n > 0 ? n : null
}
