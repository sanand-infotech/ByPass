import type { NextRequest } from "next/server"

import { verifyRestApiKey } from "@/lib/api/auth"
import { apiCorsPreflight, apiOk } from "@/lib/api/response"
import { hasOlaMapsCredentials } from "@/lib/ola-maps/client"
import { notificationsConfigured } from "@/lib/services/notifications"

export async function OPTIONS() {
  return apiCorsPreflight()
}

export async function GET(req: NextRequest) {
  const keyError = verifyRestApiKey(req)
  if (keyError) return keyError

  return apiOk({
    service: "urbanroutes-portal-api",
    version: "v1",
    timestamp: new Date().toISOString(),
    olaMapsConfigured: hasOlaMapsCredentials(),
    // True when NOTIFICATION_URL and the anon key are set. Push is silently off without them.
    notificationsConfigured: notificationsConfigured(),
  })
}
