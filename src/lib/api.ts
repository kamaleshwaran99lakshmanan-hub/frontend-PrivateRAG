import type {
  ApiError, ChatRequest, ChatResponse, DocumentDetail, DocumentSummary, HealthResponse, IngestResponse,
} from '../../shared/contracts'
import { WORKSPACE_HEADER } from '../../shared/constants'

const WORKSPACE_KEY = 'private-rag.workspace'

/** An unguessable ID that keeps this browser's documents apart from other visitors'. */
function workspaceId(): string {
  let id = localStorage.getItem(WORKSPACE_KEY)
  if (!id) {
    id = randomUuid()
    localStorage.setItem(WORKSPACE_KEY, id)
  }
  return id
}

/** `crypto.randomUUID` only exists on HTTPS and localhost; self-hosting on a LAN may be neither. */
function randomUuid(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5')
}

export class ApiRequestError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message)
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let response: Response
  try {
    response = await fetch(path, { ...init, headers: { ...init.headers, [WORKSPACE_HEADER]: workspaceId() } })
  } catch {
    throw new ApiRequestError('network', 'Could not reach the server.')
  }
  const body: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const error = (body as Partial<ApiError & IngestResponse> | null) ?? {}
    // A batch in which every file failed is a 422 that lists the reason per file.
    if (error.failed?.length) return body as T
    throw new ApiRequestError(
      error.error?.code ?? 'http_error',
      error.error?.message ?? `The server returned an error (HTTP ${response.status}).`,
    )
  }
  return body as T
}

export const api = {
  health: () => request<HealthResponse>('/api/health'),
  documents: () => request<{ documents: DocumentSummary[] }>('/api/documents').then((body) => body.documents),
  document: (docId: string) => request<DocumentDetail>(`/api/documents?id=${encodeURIComponent(docId)}`),
  deleteDocument: (docId: string) =>
    request<unknown>(`/api/documents?id=${encodeURIComponent(docId)}`, { method: 'DELETE' }),
  ingest: (files: File[]) => {
    const body = new FormData()
    for (const file of files) body.append('files', file)
    return request<IngestResponse>('/api/ingest', { method: 'POST', body })
  },
  chat: (body: ChatRequest) =>
    request<ChatResponse>('/api/chat', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
}

export const errorMessage = (error: unknown) => (error instanceof Error ? error.message : 'Something went wrong.')
