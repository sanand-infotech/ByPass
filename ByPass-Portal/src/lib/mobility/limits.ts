import { MemoryRateLimiter, type RateLimitRule } from "../security/rate-limit.ts"

/** One limiter shared by the mobility routes on this instance. */
export const callerLimiter = new MemoryRateLimiter()

/**
 * Per-account limits for routes that cost money (each call is an Ola Maps request) or could flood other
 * people (chat). Counted per server instance, so they stop a runaway loop or a scripted abuser on one
 * instance; generous enough that typing an address or chatting never hits them.
 */
export const CALLER_LIMITS = {
  /** Place search as you type, and the map pin's address. */
  places: [
    { limit: 60, windowMs: 60_000 },
    { limit: 600, windowMs: 60 * 60_000 },
  ],
  /** Prices for a trip: a route from the maps service each time. */
  route: [
    { limit: 20, windowMs: 60_000 },
    { limit: 200, windowMs: 60 * 60_000 },
  ],
  /** Chat messages. */
  chat: [{ limit: 30, windowMs: 60_000 }],
} satisfies Record<string, RateLimitRule[]>

export type CallerLimit = keyof typeof CALLER_LIMITS

/** Counts one call; null when allowed, otherwise the seconds to wait. */
export function checkCallerLimit(limiter: MemoryRateLimiter, bucket: CallerLimit, accountId: string): number | null {
  const hit = limiter.hit(`${bucket}:${accountId}`, CALLER_LIMITS[bucket])
  return hit.ok ? null : Math.max(1, Math.ceil(hit.retryAfterMs / 1000))
}
