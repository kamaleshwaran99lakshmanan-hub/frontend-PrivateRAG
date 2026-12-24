import { createHash } from 'node:crypto'
import { AppError } from '../errors.js'
import type { Embedder } from '../llm/types.js'
import { chunkDocument, type ChunkOptions } from './chunker.js'
import { parseDocument } from './parser.js'
import type { Chunk, StoredDocument } from './types.js'

const MAX_CHUNKS_PER_DOCUMENT = 2_000

/**
 * Text that is embedded and keyword-indexed for a chunk. Prefixing the file and
 * heading path lets a chunk match on context its body never repeats.
 */
export const indexText = (chunk: Pick<Chunk, 'filename' | 'section' | 'text'>) =>
  `${chunk.filename.replace(/\.\w+$/, '').replace(/[-_]+/g, ' ')} | ${chunk.section}\n${chunk.text}`

export async function ingestDocument(
  file: { filename: string; bytes: Uint8Array },
  options: { embedder: Embedder; chunking: ChunkOptions },
): Promise<StoredDocument> {
  const parsed = await parseDocument(file.filename, file.bytes)
  // Content-addressed: re-uploading the same file replaces it instead of duplicating it.
  const docId = createHash('sha256').update(file.filename).update('\0').update(parsed.text).digest('hex').slice(0, 12)

  const chunks = chunkDocument({ ...parsed, docId, filename: file.filename }, options.chunking)
  if (chunks.length > MAX_CHUNKS_PER_DOCUMENT) {
    throw new AppError(413, 'document_too_large', `The document produces more than ${MAX_CHUNKS_PER_DOCUMENT} chunks.`)
  }
  const vectors = await options.embedder.embed(chunks.map(indexText), 'document')

  return {
    summary: {
      docId,
      filename: file.filename,
      mimeType: parsed.mimeType,
      chars: parsed.text.length,
      chunkCount: chunks.length,
      ...(parsed.pageStarts && { pageCount: parsed.pageStarts.length }),
      sections: [...new Set(chunks.map((chunk) => chunk.section).filter(Boolean))],
      embeddingModel: options.embedder.id,
      createdAt: new Date().toISOString(),
    },
    text: parsed.text,
    chunks: chunks.map((chunk, index) => ({ ...chunk, vector: vectors[index]! })),
  }
}
