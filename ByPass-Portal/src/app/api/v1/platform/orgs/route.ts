import type { NextRequest } from "next/server"

import { authenticatePlatformRequest } from "@/lib/api/platform-auth"
import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"
import { createOrganizationWithOwner, listOrganizations, parseOrgListFilter } from "@/lib/platform/data"

export async function OPTIONS() {
  return apiCorsPreflight()
}

/** Organisations with owner and headline counts. ?status=current (default) | all | active | disabled | deleted */
export async function GET(req: NextRequest) {
  const auth = await authenticatePlatformRequest(req)
  if ("response" in auth) return auth.response
  try {
    return apiOk({ items: await listOrganizations(auth.ctx.admin, parseOrgListFilter(req.nextUrl.searchParams.get("status"))) })
  } catch (e) {
    return apiError(e instanceof Error ? e.message : "Could not load organisations.", 500)
  }
}

/** Creates an organisation and its owner's sign-in. The temporary password is returned once. */
export async function POST(req: NextRequest) {
  const auth = await authenticatePlatformRequest(req)
  if ("response" in auth) return auth.response
  let body: unknown
  try {
    body = await req.json()
  } catch {
    return apiError("Invalid JSON request body.", 400, "invalid_json")
  }
  const result = await createOrganizationWithOwner(auth.ctx.admin, body)
  if (!result.ok) return apiError(result.error, 400)
  return apiOk({ org: result.org, owner: result.owner }, 201)
}
