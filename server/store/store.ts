import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { AppConfig } from '../config.js'
import { AppError } from '../errors.js'
import type { StoredDocument } from '../rag/types.js'
import { decodeDocument, encodeDocument } from './codec.js'

/**
 * Documents grouped by workspace. Callers must pass a validated workspace ID
 * (a UUID); the file store uses it as a directory name.
 */
export interface DocumentStore {
  readonly kind: string
  /** False when data can vanish between requests, as on serverless instances without a database. */
  readonly durable: boolean
  list(workspaceId: string): Promise<StoredDocument[]>
  put(workspaceId: string, doc: StoredDocument): Promise<void>
  delete(workspaceId: string, docId: string): Promise<boolean>
}

const byCreation = (a: StoredDocument, b: StoredDocument) =>
  a.summary.createdAt.localeCompare(b.summary.createdAt) || a.summary.filename.localeCompare(b.summary.filename)

/** Upper bound on workspaces kept in memory, so an idle public instance can't grow without limit. */
const MAX_WORKSPACES = 200

export class MemoryStore implements DocumentStore {
  readonly kind = 'memory'
  readonly durable = false
  private readonly workspaces = new Map<string, Map<string, StoredDocument>>()

  async list(workspaceId: string) {
    return [...(this.workspaces.get(workspaceId)?.values() ?? [])].sort(byCreation)
  }

  async put(workspaceId: string, doc: StoredDocument) {
    const docs = this.workspaces.get(workspaceId) ?? new Map<string, StoredDocument>()
    docs.set(doc.summary.docId, doc)
    // Re-inserting moves the workspace to the end, making the first key the least recently written.
    this.workspaces.delete(workspaceId)
    this.workspaces.set(workspaceId, docs)
    if (this.workspaces.size > MAX_WORKSPACES) {
      this.workspaces.delete(this.workspaces.keys().next().value!)
    }
  }

  async delete(workspaceId: string, docId: string) {
    return this.workspaces.get(workspaceId)?.delete(docId) ?? false
  }
}

const isMissing = (error: unknown) => (error as NodeJS.ErrnoException).code === 'ENOENT'

export class FileStore implements DocumentStore {
  readonly kind = 'file'
  readonly durable = true

  constructor(private readonly dir: string) {}

  private path(workspaceId: string, docId: string) {
    if (!/^[a-f0-9]{12}$/.test(docId)) throw new AppError(404, 'document_not_found', 'Document not found.')
    return join(this.dir, workspaceId, `${docId}.json`)
  }

  async list(workspaceId: string) {
    let names: string[]
    try {
      names = await readdir(join(this.dir, workspaceId))
    } catch (error) {
      if (isMissing(error)) return []
      throw error
    }
    const files = names.filter((name) => name.endsWith('.json'))
    const docs = await Promise.all(files.map((name) => readFile(join(this.dir, workspaceId, name), 'utf8')))
    return docs.map(decodeDocument).sort(byCreation)
  }

  async put(workspaceId: string, doc: StoredDocument) {
    const path = this.path(workspaceId, doc.summary.docId)
    await mkdir(join(this.dir, workspaceId), { recursive: true })
    // Write then rename, so a crash can't leave a half-written index behind.
    const temporary = `${path}.${process.pid}.tmp`
    await writeFile(temporary, encodeDocument(doc))
    await rename(temporary, path)
  }

  async delete(workspaceId: string, docId: string) {
    try {
      await rm(this.path(workspaceId, docId))
      return true
    } catch (error) {
      if (isMissing(error)) return false
      throw error
    }
  }
}

/** Upstash Redis over REST: works from serverless functions without a connection pool or an SDK. */
export class RedisStore implements DocumentStore {
  readonly kind = 'redis'
  readonly durable = true
  private static readonly TTL_SECONDS = 7 * 24 * 60 * 60

  constructor(private readonly options: { url: string; token: string }) {}

  private async command<T>(...command: (string | number)[]): Promise<T> {
    const response = await fetch(this.options.url, {
      method: 'POST',
      headers: { authorization: `Bearer ${this.options.token}` },
      body: JSON.stringify(command),
      signal: AbortSignal.timeout(15_000),
    })
    const body = (await response.json().catch(() => ({}))) as { result?: T; error?: string }
    if (!response.ok || body.error) {
      console.error(`[store] redis ${command[0]} failed: HTTP ${response.status} ${body.error ?? ''}`)
      throw new AppError(502, 'storage_error', 'The document store is unavailable.')
    }
    return body.result as T
  }

  private key = (workspaceId: string) => `private-rag:${workspaceId}`

  async list(workspaceId: string) {
    const values = await this.command<string[]>('HVALS', this.key(workspaceId))
    return values.map(decodeDocument).sort(byCreation)
  }

  async put(workspaceId: string, doc: StoredDocument) {
    await this.command('HSET', this.key(workspaceId), doc.summary.docId, encodeDocument(doc))
    await this.command('EXPIRE', this.key(workspaceId), RedisStore.TTL_SECONDS)
  }

  async delete(workspaceId: string, docId: string) {
    return (await this.command<number>('HDEL', this.key(workspaceId), docId)) > 0
  }
}

// Kept on globalThis so in-memory data survives module reloads in dev and warm serverless invocations.
const shared = globalThis as typeof globalThis & { __privateRagMemoryStore?: MemoryStore }

export function createStore(config: AppConfig): DocumentStore {
  switch (config.storage.kind) {
    case 'redis':
      return new RedisStore(config.storage)
    case 'file':
      return new FileStore(config.storage.dir)
    case 'memory':
      return (shared.__privateRagMemoryStore ??= new MemoryStore())
  }
}
