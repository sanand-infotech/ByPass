import "server-only"

import type { NextRequest } from "next/server"

import { authenticatePlatformRequest, type PlatformContext } from "@/lib/api/platform-auth"
import { apiError, apiOk } from "@/lib/api/response"
import type { MutationResult } from "@/lib/platform/org-admin"

/** Runs a platform route: checks access, turns thrown errors into a 500 with the message. */
export async function platformRoute(req: NextRequest, run: (ctx: PlatformContext) => Promise<Response>): Promise<Response> {
  const auth = await authenticatePlatformRequest(req)
  if ("response" in auth) return auth.response
  try {
    return await run(auth.ctx)
  } catch (e) {
    return apiError(e instanceof Error ? e.message : "Something went wrong.", 500)
  }
}

/** A positive whole-number id from the path, or null. */
export function idParam(raw: string): number | null {
  const n = Number(raw)
  return Number.isInteger(n) && n > 0 ? n : null
}

export async function readJson(req: NextRequest): Promise<{ body: unknown } | { response: Response }> {
  try {
    return { body: await req.json() }
  } catch {
    return { response: apiError("Invalid JSON request body.", 400, "invalid_json") }
  }
}

export function fromResult<T>(result: MutationResult<T>, okStatus = 200): Response {
  return result.ok ? apiOk(result.data, okStatus) : apiError(result.error, result.status ?? 400)
}

export const actorOf = (ctx: PlatformContext) => ({ authUserId: ctx.authUserId, email: ctx.email })
