import { AppError } from '../errors.js'

export class UpstreamError extends AppError {
  constructor(
    readonly upstreamStatus: number,
    readonly body: string,
    provider: string,
  ) {
    super(502, 'llm_upstream_error', describe(upstreamStatus, provider))
    this.name = 'UpstreamError'
  }
}

function describe(status: number, provider: string): string {
  if (status === 401 || status === 403) return `${provider} rejected the server's credentials.`
  if (status === 404) return `${provider} could not find the configured model or endpoint.`
  if (status === 429) return `${provider} is rate limiting requests. Try again shortly.`
  return `${provider} returned an error (HTTP ${status}).`
}

const RETRYABLE = new Set([408, 409, 429, 500, 502, 503, 504])
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** JSON POST with a timeout and bounded retries on transient failures. */
export async function postJson(
  url: string,
  body: unknown,
  options: { provider: string; headers?: Record<string, string>; timeoutMs: number; retries?: number },
): Promise<unknown> {
  const retries = options.retries ?? 2
  for (let attempt = 0; ; attempt++) {
    let response: Response
    try {
      response = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...options.headers },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(options.timeoutMs),
      })
      if (response.ok) return await response.json()
    } catch (error) {
      if (error instanceof Error && error.name === 'TimeoutError') {
        throw new AppError(504, 'llm_timeout', `${options.provider} did not respond in time.`)
      }
      if (attempt < retries) {
        await sleep(300 * 2 ** attempt)
        continue
      }
      throw new AppError(502, 'llm_unreachable', `Could not reach ${options.provider}.`)
    }

    const text = await response.text().catch(() => '')
    if (attempt < retries && RETRYABLE.has(response.status)) {
      const retryAfter = Number(response.headers.get('retry-after'))
      const wait = retryAfter > 0 ? retryAfter * 1000 : 500 * 2 ** attempt
      await sleep(Math.min(wait, 8_000))
      continue
    }
    console.error(`[llm] ${options.provider} HTTP ${response.status}: ${text.slice(0, 500)}`)
    throw new UpstreamError(response.status, text, options.provider)
  }
}
