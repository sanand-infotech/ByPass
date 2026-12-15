import type { NextRequest } from "next/server"

import { verifyRestApiKey } from "@/lib/api/auth"
import { apiCorsPreflight, apiOk } from "@/lib/api/response"
import { hasOlaMapsCredentials } from "@/lib/ola-maps/client"
import { loadServiceAccount } from "@/lib/services/fcm"
import { notificationsConfigured, notificationsMode, notificationsSetupIssue } from "@/lib/services/notifications"

function pushProjectId(): string | null {
  const sa = loadServiceAccount()
  return sa.ok ? sa.account.project_id : null
}

export async function OPTIONS() {
  return apiCorsPreflight()
}

export async function GET(req: NextRequest) {
  const keyError = verifyRestApiKey(req)
  if (keyError) return keyError

  return apiOk({
    service: "bypass-portal-api",
    version: "v1",
    timestamp: new Date().toISOString(),
    olaMapsConfigured: hasOlaMapsCredentials(),
    // Push is silently off without a Firebase service account (or NOTIFICATION_URL). Names only, never values.
    notificationsConfigured: notificationsConfigured(),
    notificationsMode: notificationsMode(),
    notificationsIssue: notificationsSetupIssue(),
    // Must match project_id in the apps' google-services.json, or FCM rejects every send.
    pushProjectId: pushProjectId(),
  })
}
