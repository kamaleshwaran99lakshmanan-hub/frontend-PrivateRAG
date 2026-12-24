/**
 * The whole HTTP API as Web-standard `Request → Response` functions. Vercel, the
 * Vite dev server and the standalone Node server all run exactly this code.
 */
import { z } from 'zod'
import {
  ChatRequestSchema,
  type ApiError,
  type ChatResponse,
  type DocumentDetail,
  type DocumentSummary,
  type HealthResponse,
  type IngestResponse,
} from '../../shared/contracts.js'
import { MAX_UPLOAD_BYTES, WORKSPACE_HEADER } from '../../shared/constants.js'
import { runAgent } from '../agent/agent.js'
import { loadConfig } from '../config.js'
import { AppError } from '../errors.js'
import { createEmbedder, createLlm } from '../llm/provider.js'
import { ingestDocument } from '../rag/ingest.js'
import type { StoredDocument } from '../rag/types.js'
import { createStore } from '../store/store.js'
import { enforceRateLimit } from './rateLimit.js'

const MAX_FILES_PER_REQUEST = 10
const MAX_DOCUMENTS_PER_WORKSPACE = 50
const MAX_CHAT_BODY_BYTES = 512 * 1024

const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { 'cache-control': 'no-store' } })

type Handler = (request: Request) => Promise<Response>

/** Turns every failure into the same JSON shape without leaking internals. */
const guarded =
  (handler: Handler): Handler =>
  async (request) => {
    try {
      return await handler(request)
    } catch (error) {
      if (error instanceof AppError) {
        const body: ApiError = { error: { code: error.code, message: error.message } }
        return json(body, error.status)
      }
      console.error('[api] unhandled error', error)
      return json({ error: { code: 'internal_error', message: 'Something went wrong.' } } satisfies ApiError, 500)
    }
  }

/** The workspace ID is a random UUID minted by the browser. It is what separates visitors' documents. */
function workspaceOf(request: Request): string {
  const parsed = z.uuid().safeParse(request.headers.get(WORKSPACE_HEADER))
  if (!parsed.success) throw new AppError(400, 'missing_workspace', `A UUID is required in ${WORKSPACE_HEADER}.`)
  return parsed.data.toLowerCase()
}

function assertBodySize(request: Request, limit: number) {
  if (Number(request.headers.get('content-length') ?? 0) > limit) {
    throw new AppError(413, 'body_too_large', `The request exceeds ${Math.floor(limit / 1024)} KB.`)
  }
}

export const health: Handler = guarded(async () => {
  const config = loadConfig()
  const llm = config.llm ? createLlm(config) : null
  const embedder = createEmbedder(config)
  const store = createStore(config)
  return json({
    llm: { configured: llm !== null, provider: llm?.name ?? null, model: llm?.model ?? null },
    embeddings: { model: embedder.id, semantic: embedder.semantic },
    storage: { kind: store.kind, durable: store.durable },
  } satisfies HealthResponse)
})

export const ingest: Handler = guarded(async (request) => {
  const config = loadConfig()
  enforceRateLimit(request, config.rateLimitPerMinute)
  const workspaceId = workspaceOf(request)
  assertBodySize(request, MAX_UPLOAD_BYTES + 64 * 1024)

  const form = await request.formData().catch(() => {
    throw new AppError(400, 'invalid_form', 'Expected multipart/form-data with one or more "files".')
  })
  const files = form.getAll('files').flatMap((entry) => (typeof entry === 'string' ? [] : [entry]))
  if (files.length === 0) throw new AppError(400, 'no_files', 'No files were uploaded.')
  if (files.length > MAX_FILES_PER_REQUEST) {
    throw new AppError(400, 'too_many_files', `Upload at most ${MAX_FILES_PER_REQUEST} files at a time.`)
  }

  const store = createStore(config)
  const embedder = createEmbedder(config)
  const existing = await store.list(workspaceId)
  const documents: DocumentSummary[] = []
  const failed: IngestResponse['failed'] = []

  for (const file of files) {
    const filename = file.name.split(/[\\/]/).pop()!.slice(0, 200)
    try {
      if (file.size > MAX_UPLOAD_BYTES) throw new AppError(413, 'file_too_large', 'Files can be at most 4 MB.')
      if (existing.length + documents.length >= MAX_DOCUMENTS_PER_WORKSPACE) {
        throw new AppError(409, 'workspace_full', `A workspace holds at most ${MAX_DOCUMENTS_PER_WORKSPACE} documents.`)
      }
      const doc = await ingestDocument(
        { filename, bytes: new Uint8Array(await file.arrayBuffer()) },
        { embedder, chunking: config.chunking },
      )
      await store.put(workspaceId, doc)
      // A new version of a file replaces the old one, so answers can't mix the two.
      for (const old of existing) {
        if (old.summary.filename === filename && old.summary.docId !== doc.summary.docId) {
          await store.delete(workspaceId, old.summary.docId)
        }
      }
      documents.push(doc.summary)
    } catch (error) {
      if (!(error instanceof AppError)) throw error
      failed.push({ filename, error: error.message })
    }
  }
  return json({ documents, failed } satisfies IngestResponse, documents.length > 0 ? 200 : 422)
})

const findOr404 = (documents: StoredDocument[], docId: string) => {
  const doc = documents.find(({ summary }) => summary.docId === docId)
  if (!doc) throw new AppError(404, 'document_not_found', 'Document not found.')
  return doc
}

export const listDocuments: Handler = guarded(async (request) => {
  const store = createStore(loadConfig())
  const documents = await store.list(workspaceOf(request))
  const docId = new URL(request.url).searchParams.get('id')
  if (!docId) return json({ documents: documents.map((doc) => doc.summary) })

  const { summary, text, chunks } = findOr404(documents, docId)
  return json({
    ...summary,
    text,
    chunks: chunks.map(({ chunkId, chunkIndex, section, page, charRange }) => ({
      chunkId, chunkIndex, section, page, charRange,
    })),
  } satisfies DocumentDetail)
})

export const deleteDocument: Handler = guarded(async (request) => {
  const workspaceId = workspaceOf(request)
  const docId = new URL(request.url).searchParams.get('id') ?? ''
  const deleted = await createStore(loadConfig()).delete(workspaceId, docId)
  if (!deleted) throw new AppError(404, 'document_not_found', 'Document not found.')
  return json({ deleted: docId })
})

export const chat: Handler = guarded(async (request) => {
  const config = loadConfig()
  enforceRateLimit(request, config.rateLimitPerMinute)
  const workspaceId = workspaceOf(request)
  assertBodySize(request, MAX_CHAT_BODY_BYTES)

  const parsed = ChatRequestSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) throw new AppError(400, 'invalid_request', z.prettifyError(parsed.error))
  const { question, history, docId } = parsed.data

  const llm = createLlm(config)
  const embedder = createEmbedder(config)
  const documents = await createStore(config).list(workspaceId)
  if (documents.length === 0) {
    throw new AppError(409, 'no_documents', 'This workspace has no indexed documents. Upload some first.')
  }
  if (docId) findOr404(documents, docId)
  const stale = documents.filter((doc) => doc.summary.embeddingModel !== embedder.id)
  if (stale.length > 0) {
    throw new AppError(
      409,
      'stale_index',
      `The embedding model changed since these files were indexed: ${stale.map((d) => d.summary.filename).join(', ')}. Upload them again.`,
    )
  }

  const { context: _context, ...response } = await runAgent({
    llm,
    embedder,
    documents,
    question,
    history,
    docId,
    maxSteps: config.maxSteps,
    contextBudgetTokens: config.contextBudgetTokens,
  })
  return json(response satisfies ChatResponse)
})

const ROUTES: Record<string, Record<string, Handler>> = {
  '/api/health': { GET: health },
  '/api/ingest': { POST: ingest },
  '/api/documents': { GET: listDocuments, DELETE: deleteDocument },
  '/api/chat': { POST: chat },
}

/** Router for the hosts that have no file-based routing (Vite dev server, standalone Node). */
export const route: Handler = guarded(async (request) => {
  const methods = ROUTES[new URL(request.url).pathname]
  if (!methods) throw new AppError(404, 'not_found', 'Unknown API route.')
  const handler = methods[request.method]
  if (!handler) throw new AppError(405, 'method_not_allowed', `${request.method} is not supported here.`)
  return handler(request)
})
