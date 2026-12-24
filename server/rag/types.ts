import type { DocumentSummary, RetrievalScores } from '../../shared/contracts.js'

export interface Chunk {
  chunkId: string
  docId: string
  filename: string
  /** Heading path, e.g. `Service Agreement > 4. Credits`. */
  section: string
  chunkIndex: number
  /** Half-open offsets into the document text: `text === doc.text.slice(...charRange)`. */
  charRange: [number, number]
  page?: number
  text: string
}

export interface IndexedChunk extends Chunk {
  vector: number[]
}

export interface StoredDocument {
  summary: DocumentSummary
  text: string
  chunks: IndexedChunk[]
}

export interface RetrievedChunk {
  chunk: IndexedChunk
  scores: RetrievalScores
}
