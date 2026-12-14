// Fixed-window counters kept in memory. Fast first line of defence that needs no network call: it catches
// bursts that reach one server instance. The durable, cross-instance limits live in the database
// (see form-guard.ts). Import-free so node:test can load it.

export type RateLimitRule = { limit: number; windowMs: number }

export type RateLimitResult = { ok: true } | { ok: false; retryAfterMs: number }

type Bucket = { count: number; resetAt: number }

export class MemoryRateLimiter {
  private buckets = new Map<string, Bucket>()
  private readonly now: () => number
  private readonly maxKeys: number

  constructor(now: () => number = () => Date.now(), maxKeys = 10_000) {
    this.now = now
    this.maxKeys = maxKeys
  }

  /** Counts one hit for `key` against every rule; refuses (without counting) if any rule is already full. */
  hit(key: string, rules: RateLimitRule[]): RateLimitResult {
    const now = this.now()
    let retryAfterMs = 0
    for (const rule of rules) {
      const bucket = this.buckets.get(`${key}|${rule.windowMs}`)
      if (bucket && bucket.resetAt > now && bucket.count >= rule.limit) {
        retryAfterMs = Math.max(retryAfterMs, bucket.resetAt - now)
      }
    }
    if (retryAfterMs > 0) return { ok: false, retryAfterMs }

    for (const rule of rules) {
      const id = `${key}|${rule.windowMs}`
      const bucket = this.buckets.get(id)
      if (!bucket || bucket.resetAt <= now) this.buckets.set(id, { count: 1, resetAt: now + rule.windowMs })
      else bucket.count += 1
    }
    this.prune(now)
    return { ok: true }
  }

  private prune(now: number) {
    if (this.buckets.size <= this.maxKeys) return
    for (const [id, bucket] of this.buckets) {
      if (bucket.resetAt <= now) this.buckets.delete(id)
    }
    // Still too many live keys (a flood of unique IPs): drop the oldest entries.
    const excess = this.buckets.size - this.maxKeys
    if (excess > 0) {
      let removed = 0
      for (const id of this.buckets.keys()) {
        this.buckets.delete(id)
        if (++removed >= excess) break
      }
    }
  }
}
