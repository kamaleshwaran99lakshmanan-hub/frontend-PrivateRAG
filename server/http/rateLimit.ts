import { AppError } from '../errors.js'

const WINDOW_MS = 60_000
const hits = new Map<string, number[]>()

/**
 * Best-effort sliding window per client IP. State is per instance, so on
 * serverless this slows casual abuse of the LLM key rather than strictly capping it.
 */
export function enforceRateLimit(request: Request, limitPerMinute: number, now = Date.now()): void {
  if (limitPerMinute === 0) return
  const client = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'local'
  const recent = (hits.get(client) ?? []).filter((time) => now - time < WINDOW_MS)
  if (recent.length >= limitPerMinute) {
    throw new AppError(429, 'rate_limited', 'Too many requests. Wait a minute and try again.')
  }
  recent.push(now)
  hits.set(client, recent)
  if (hits.size > 10_000) hits.delete(hits.keys().next().value!)
}
