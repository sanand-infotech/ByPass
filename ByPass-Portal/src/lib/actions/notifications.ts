"use server"

import { getCurrentUserResult } from "@/lib/auth/current-user"
import { getTodaySnapshot } from "@/lib/data/dashboard"
import { getAttentionBlock, type AttentionBlock } from "@/lib/data/dashboard-extras"

export type NotificationSummary = AttentionBlock & { total: number; error?: string }

const EMPTY: NotificationSummary = { items: [], tickets: [], requests: [], total: 0 }

/**
 * What the header bell shows: the same "needs attention" queues as the Home
 * dashboard (tickets waiting, documents to review, unassigned / late trips,
 * disputes, expiring paperwork). Read-only, org-scoped by RLS and the org id.
 */
export async function getNotificationSummary(): Promise<NotificationSummary> {
  const result = await getCurrentUserResult()
  if (result.status !== "ok" || !result.user.orgId) return EMPTY
  const orgId = result.user.orgId

  try {
    const block = await getAttentionBlock(orgId, getTodaySnapshot(orgId))
    return {
      ...block.data,
      total: block.data.items.reduce((sum, i) => sum + i.count, 0),
      error: block.error,
    }
  } catch (err) {
    return { ...EMPTY, error: err instanceof Error ? err.message : "Could not load notifications" }
  }
}
