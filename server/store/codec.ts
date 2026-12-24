import { AppError } from '../errors.js'
import type { StoredDocument } from '../rag/types.js'

type EncodedDocument = Omit<StoredDocument, 'text' | 'chunks'> & {
  text: string
  chunks: (Omit<StoredDocument['chunks'][number], 'text' | 'vector'> & { vector: string })[]
}

/** Vectors as base64 float32 (about 4x smaller than JSON); chunk text is re-sliced from the document. */
export function encodeDocument(doc: StoredDocument): string {
  const encoded: EncodedDocument = {
    ...doc,
    chunks: doc.chunks.map(({ text: _, vector, ...chunk }) => ({
      ...chunk,
      vector: Buffer.from(new Float32Array(vector).buffer).toString('base64'),
    })),
  }
  return JSON.stringify(encoded)
}

export function decodeDocument(raw: string): StoredDocument {
  try {
    const doc = JSON.parse(raw) as EncodedDocument
    return {
      ...doc,
      chunks: doc.chunks.map((chunk) => {
        const bytes = Uint8Array.from(Buffer.from(chunk.vector, 'base64'))
        return {
          ...chunk,
          text: doc.text.slice(...chunk.charRange),
          vector: Array.from(new Float32Array(bytes.buffer)),
        }
      }),
    }
  } catch {
    throw new AppError(500, 'corrupt_index', 'A stored document could not be read. Delete it and upload it again.')
  }
}
