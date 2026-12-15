import type { NextRequest } from "next/server"
import { z } from "zod"

import { authenticateRestRequest } from "@/lib/api/auth"
import { apiCorsPreflight, apiDbError, apiError, apiOk } from "@/lib/api/response"

const uploadSignatureSchema = z.object({
  path: z
    .string()
    .trim()
    .min(1)
    .max(255)
    .refine((p) => !p.includes("..") && !p.startsWith("/"), "Invalid storage path."),
  pngBase64: z.string().min(1),
})

export async function OPTIONS() {
  return apiCorsPreflight()
}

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

  const parsed = uploadSignatureSchema.safeParse(body)
  if (!parsed.success) {
    return apiError(
      parsed.error.issues[0]?.message || "Invalid payload",
      400,
      "invalid_payload"
    )
  }

  if (ctx.userType === "passenger") {
    return apiError("Forbidden: passengers cannot upload signatures.", 403, "forbidden")
  }
  if (ctx.userType === "driver" && !ctx.canDispatch) {
    // Drivers may only sign trips assigned to them: path must be trip_<id>_*.png.
    const match = /^trip_(\d+)_[\w-]+\.png$/.exec(parsed.data.path)
    if (!match || !ctx.driverId) {
      return apiError("Forbidden: signature path must be trip_<id>_*.png.", 403, "forbidden")
    }
    const { data: ownTrip } = await ctx.supabase
      .from("trips")
      .select("id")
      .eq("id", Number(match[1]))
      .eq("org_id", ctx.orgId)
      .eq("driver_id", ctx.driverId)
      .maybeSingle()
    if (!ownTrip) {
      return apiError("Forbidden: trip is not assigned to this driver.", 403, "forbidden")
    }
  }
  const bytes = Buffer.from(parsed.data.pngBase64, "base64")
  if (bytes.length === 0) {
    return apiError("Signature image payload is empty.", 400, "invalid_payload")
  }

  const { error } = await ctx.supabase.storage
    .from("signatures")
    .upload(parsed.data.path, bytes, {
      contentType: "image/png",
      upsert: false,
    })

  if (error) return apiDbError(error, 400)
  return apiOk({ path: parsed.data.path }, 201)
}
