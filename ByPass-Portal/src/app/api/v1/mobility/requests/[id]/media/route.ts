import type { NextRequest } from "next/server"

import { randomBytes } from "node:crypto"

import { apiCorsPreflight, apiError, apiOk } from "@/lib/api/response"
import { idParam, mobilityRoute, readBody } from "@/lib/mobility/handler"
import { mediaSchema, tripPhotoPath } from "@/lib/mobility/quick"
import { mobilityStorage } from "@/lib/mobility/quick-server"

export async function OPTIONS() {
  return apiCorsPreflight()
}

const BUCKET = "mobility-trips"

/**
 * Parcel photos, step 1: a one-time upload URL for the assigned pilot (pickup photo at the pickup, delivery photo
 * on the way or at the drop). The app PUTs the JPG or PNG there, then sends the path with /start or /complete,
 * which check it belongs to this request.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return mobilityRoute(req, async (ctx) => {
    const id = idParam((await params).id)
    if (!id) return apiError("Trip not found.", 404, "not_found")
    const body = await readBody(req, mediaSchema)
    if ("response" in body) return body.response
    const { data: r, error } = await ctx.db.from("ride_requests").select("kind, status, pilot_id").eq("id", id).maybeSingle()
    if (error) throw error
    if (!r || r.pilot_id !== ctx.authUserId) return apiError("Trip not found.", 404, "not_found")
    if (r.kind !== "parcel") return apiError("Photos are only for parcels.", 409, "invalid_state")
    const allowed = body.data.kind === "pickup_photo" ? ["arrived_pickup"] : ["in_progress", "arrived_drop"]
    if (!allowed.includes(r.status as string)) return apiError("This photo can't be taken now.", 409, "invalid_state")

    const storage = mobilityStorage()
    if (!storage) return apiError("The server isn't configured.", 500)
    const path = tripPhotoPath(id, body.data.kind, body.data.contentType, randomBytes(12).toString("hex"))
    const { data, error: signError } = await storage.from(BUCKET).createSignedUploadUrl(path)
    if (signError || !data) return apiError("Could not prepare the upload. Try again.", 502, "upload_unavailable")
    return apiOk({ path, uploadUrl: data.signedUrl, contentType: body.data.contentType, maxBytes: 10 * 1024 * 1024 })
  })
}

/** A parcel photo for the sender or the pilot to look at: a signed link valid for 10 minutes. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return mobilityRoute(req, async (ctx) => {
    const id = idParam((await params).id)
    if (!id) return apiError("Trip not found.", 404, "not_found")
    const kind = req.nextUrl.searchParams.get("kind") === "pickup_photo" ? "pickup_photo_path" : "delivery_photo_path"
    // RLS: only the sender, the pilot and admins can read the parcel row.
    const { data, error } = await ctx.db.from("parcel_details").select("pickup_photo_path, delivery_photo_path").eq("request_id", id).maybeSingle()
    if (error) throw error
    const path = (data as Record<string, string | null> | null)?.[kind]
    if (!path) return apiError("No photo yet.", 404, "not_found")
    const storage = mobilityStorage()
    if (!storage) return apiError("The server isn't configured.", 500)
    const { data: signed, error: signError } = await storage.from(BUCKET).createSignedUrl(path, 600)
    if (signError || !signed) return apiError("Could not open the photo. Try again.", 502, "download_unavailable")
    return apiOk({ url: signed.signedUrl, expiresIn: 600 })
  })
}
