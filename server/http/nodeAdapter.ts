import type { IncomingMessage, ServerResponse } from 'node:http'
import { MAX_UPLOAD_BYTES } from '../../shared/contracts.js'
import { route } from './handlers.js'

const MAX_BODY_BYTES = MAX_UPLOAD_BYTES + 64 * 1024

/** Bridges Node's request/response objects to the Web-standard handlers. */
export async function handleNodeRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length
    if (size > MAX_BODY_BYTES) {
      const body = JSON.stringify({ error: { code: 'body_too_large', message: 'Uploads can be at most 4 MB.' } })
      res.writeHead(413, { 'content-type': 'application/json', connection: 'close' }).end(body)
      return
    }
    chunks.push(chunk)
  }
  const headers = new Headers()
  for (const [name, value] of Object.entries(req.headers)) {
    if (value !== undefined) headers.set(name, Array.isArray(value) ? value.join(', ') : value)
  }
  const method = req.method ?? 'GET'
  const response = await route(
    new Request(new URL(req.url ?? '/', 'http://localhost'), {
      method,
      headers,
      ...(method !== 'GET' && method !== 'HEAD' && { body: Buffer.concat(chunks) }),
    }),
  )
  res.writeHead(response.status, Object.fromEntries(response.headers))
  res.end(Buffer.from(await response.arrayBuffer()))
}
