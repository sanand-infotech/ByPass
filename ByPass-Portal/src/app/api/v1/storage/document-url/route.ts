import type { NextRequest } from "next/server"
import { z } from "zod"

import { authenticateRestRequest } from "@/lib/api/auth"
import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"

// Signed URLs are valid for 1 hour — long enough for the app session, short enough to limit exposure.
const EXPIRES_IN = 60 * 60

const schema = z.object({
  path: z
    .string()
    .trim()
    .min(1)
    .max(500)
    .refine((p) => !p.includes("..") && !p.startsWith("/"), "Invalid storage path."),
})

export async function OPTIONS() {
  return apiCorsPreflight()
}

/**
 * POST /api/v1/storage/document-url
 *
 * Returns a short-lived signed URL for a private driver document image.
 * The caller must be authenticated to this org. The path must be under
 * orgs/<orgId>/drivers/ — enforced server-side so drivers can't generate
 * URLs for other orgs' files.
 *
 * Body: { path: string }
 */
export async function POST(req: NextRequest) {
  const auth = await authenticateRestRequest(req)
  if ("response" in auth) return auth.response
  const { ctx } = auth

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return apiError("Invalid JSON request body.", 400, "invalid_json")
  }

  const parsed = schema.safeParse(body)
  if (!parsed.success) {
    return apiError(
      parsed.error.issues[0]?.message || "Invalid payload",
      400,
      "invalid_payload"
    )
  }

  const { path } = parsed.data

  // Enforce org scoping: path must start with orgs/<orgId>/
  const expectedPrefix = `orgs/${ctx.orgId}/`
  if (!path.startsWith(expectedPrefix)) {
    return apiError("Access denied: path is outside your organization.", 403, "forbidden")
  }

  const { data, error } = await ctx.supabase.storage
    .from("driver-documents")
    .createSignedUrl(path, EXPIRES_IN)

  if (error) return apiError(error.message, 400, "storage_error")
  if (!data?.signedUrl) return apiError("Could not generate signed URL.", 500)

  return apiOk({ signedUrl: data.signedUrl, expiresIn: EXPIRES_IN })
}
