import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DocumentDetail, DocumentSummary, IngestResponse } from '../shared/contracts.js'
import { route } from '../server/http/handlers.js'
import { enforceRateLimit } from '../server/http/rateLimit.js'
import { decodeDocument, encodeDocument } from '../server/store/codec.js'
import { RedisStore } from '../server/store/store.js'
import { ingestText } from './helpers.js'

let dir: string
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'private-rag-'))
  for (const name of ['OPENAI_API_KEY', 'OLLAMA_BASE_URL', 'LLM_PROVIDER', 'EMBEDDING_PROVIDER', 'VERCEL']) vi.stubEnv(name, '')
  vi.stubEnv('DATA_DIR', dir)
  vi.stubEnv('RATE_LIMIT_PER_MINUTE', '0')
})
afterEach(async () => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  await rm(dir, { recursive: true })
})

const call = async (method: string, path: string, workspace: string | null, body?: BodyInit) => {
  const response = await route(
    new Request(`http://localhost${path}`, { method, body, headers: workspace ? { 'x-workspace-id': workspace } : {} }),
  )
  return { status: response.status, body: await response.json() }
}
const form = (...files: [string, string][]) => {
  const data = new FormData()
  for (const [name, text] of files) data.append('files', new File([text], name))
  return data
}

describe('documents', () => {
  it('ingests, lists, opens and deletes, keeping workspaces apart', async () => {
    const [mine, other] = [randomUUID(), randomUUID()]
    const ingested = (await call('POST', '/api/ingest', mine, form(['a.md', '# T\n\nHello there.'], ['b.exe', 'x']))).body as IngestResponse
    expect(ingested.documents).toMatchObject([{ filename: 'a.md', chunkCount: 1 }])
    expect(ingested.failed).toMatchObject([{ filename: 'b.exe', error: expect.stringContaining('Unsupported') }])

    const { docId } = ingested.documents[0]!
    const detail = (await call('GET', `/api/documents?id=${docId}`, mine)).body as DocumentDetail
    expect(detail.text.slice(...detail.chunks[0]!.charRange)).toBe('# T\n\nHello there.')

    expect((await call('GET', '/api/documents', other)).body).toEqual({ documents: [] })
    expect((await call('GET', `/api/documents?id=${docId}`, other)).status).toBe(404)
    expect((await call('DELETE', `/api/documents?id=${docId}`, other)).status).toBe(404)
    expect((await call('DELETE', `/api/documents?id=${docId}`, mine)).status).toBe(200)
    expect((await call('GET', '/api/documents', mine)).body).toEqual({ documents: [] })
  })

  it('replaces the earlier version of a file', async () => {
    const id = randomUUID()
    await call('POST', '/api/ingest', id, form(['a.md', 'old']))
    await call('POST', '/api/ingest', id, form(['a.md', 'new']))
    const { documents } = (await call('GET', '/api/documents', id)).body as { documents: DocumentSummary[] }
    expect(documents).toHaveLength(1)
  })

  it('rejects workspace and document IDs that could escape the data directory', async () => {
    expect((await call('GET', '/api/documents', null)).status).toBe(400)
    expect((await call('GET', '/api/documents', '../../etc')).status).toBe(400)
    expect((await call('DELETE', '/api/documents?id=../../x', randomUUID())).status).toBe(404)
  })
})

describe('chat', () => {
  const ask = (workspace: string, body: unknown) => call('POST', '/api/chat', workspace, JSON.stringify(body))

  it('explains what is missing: a question, an LLM, or documents', async () => {
    const id = randomUUID()
    expect(await ask(id, {})).toMatchObject({ status: 400, body: { error: { code: 'invalid_request' } } })
    expect(await ask(id, { question: 'x' })).toMatchObject({ status: 503, body: { error: { code: 'llm_not_configured' } } })
    vi.stubEnv('OPENAI_API_KEY', 'k')
    vi.stubEnv('EMBEDDING_PROVIDER', 'local')
    expect(await ask(id, { question: 'x' })).toMatchObject({ status: 409, body: { error: { code: 'no_documents' } } })
  })

  it('refuses to compare vectors from two embedding models', async () => {
    const id = randomUUID()
    await call('POST', '/api/ingest', id, form(['a.md', 'hello']))
    vi.stubEnv('OPENAI_API_KEY', 'k')
    expect(await ask(id, { question: 'x' })).toMatchObject({ status: 409, body: { error: { code: 'stale_index' } } })
  })
})

it('health reports the setup but never the key', async () => {
  vi.stubEnv('OPENAI_API_KEY', 'sk-very-secret')
  const { body } = await call('GET', '/api/health', null)
  expect(body).toMatchObject({ llm: { configured: true } })
  expect(JSON.stringify(body)).not.toContain('sk-very-secret')
})

it('returns JSON errors for unknown routes and methods', async () => {
  expect((await call('GET', '/api/nope', null)).status).toBe(404)
  expect((await call('GET', '/api/chat', null)).status).toBe(405)
})

it('stored documents survive encoding, up to float32 precision', async () => {
  const doc = await ingestText('a.md', '# T\n\nHello there.')
  const copy = decodeDocument(encodeDocument(doc))
  expect({ ...copy, chunks: copy.chunks.map((c) => ({ ...c, vector: 0 })) }).toEqual({
    ...doc, chunks: doc.chunks.map((c) => ({ ...c, vector: 0 })),
  })
  copy.chunks[0]!.vector.forEach((value, i) => expect(value).toBeCloseTo(doc.chunks[0]!.vector[i]!, 6))
})

it('RedisStore round-trips a document through the REST protocol', async () => {
  const hash = new Map<string, string>()
  vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
    const [command, , field, value] = JSON.parse(init.body as string) as string[]
    if (command === 'HSET') hash.set(field!, value!)
    const result = command === 'HVALS' ? [...hash.values()] : command === 'HDEL' ? Number(hash.delete(field!)) : 1
    return Response.json({ result })
  })
  const store = new RedisStore({ url: 'https://redis.test', token: 't' })
  const doc = await ingestText('a.md', 'hello')
  await store.put('w', doc)
  expect((await store.list('w'))[0]!.summary).toEqual(doc.summary)
  expect(await store.delete('w', doc.summary.docId)).toBe(true)
  expect(await store.list('w')).toEqual([])
})

it('rate limits per client within a sliding minute', () => {
  const from = (ip: string) => new Request('http://x', { headers: { 'x-forwarded-for': ip } })
  enforceRateLimit(from('1.1.1.1'), 2, 0)
  enforceRateLimit(from('1.1.1.1'), 2, 1_000)
  expect(() => enforceRateLimit(from('1.1.1.1'), 2, 2_000)).toThrow('Too many requests')
  expect(() => enforceRateLimit(from('2.2.2.2'), 2, 2_000)).not.toThrow()
  expect(() => enforceRateLimit(from('1.1.1.1'), 2, 60_500)).not.toThrow()
})
