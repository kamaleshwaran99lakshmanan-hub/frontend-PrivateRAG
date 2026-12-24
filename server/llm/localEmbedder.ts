import { tokenize } from '../rag/tokenize.js'
import type { Embedder } from './types.js'

const DIMENSIONS = 1024

function fnv1a(text: string): number {
  let hash = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return hash >>> 0
}

/**
 * Dependency-free embeddings by feature hashing words and character trigrams.
 *
 * This is NOT a semantic model: it matches word forms and typos, not meaning. It
 * exists so ingestion, tests and chat-only providers such as Groq work with no
 * embeddings endpoint. The UI and eval report say when it is in use.
 */
export class LocalHashEmbedder implements Embedder {
  readonly id = 'local:hash-v1'
  readonly semantic = false

  async embed(texts: string[]): Promise<number[][]> {
    return texts.map(embedOne)
  }
}

function embedOne(text: string): number[] {
  const counts = new Map<string, number>()
  const add = (feature: string, weight: number) => counts.set(feature, (counts.get(feature) ?? 0) + weight)
  for (const token of tokenize(text)) {
    add(`w:${token}`, 1)
    const padded = `^${token}$`
    for (let i = 0; i + 3 <= padded.length; i++) add(`g:${padded.slice(i, i + 3)}`, 0.3)
  }
  const vector = new Array<number>(DIMENSIONS).fill(0)
  for (const [feature, count] of counts) {
    const hash = fnv1a(feature)
    const sign = hash & 0x80000000 ? -1 : 1
    vector[hash % DIMENSIONS]! += sign * Math.sqrt(count)
  }
  const norm = Math.hypot(...vector) || 1
  return vector.map((value) => value / norm)
}
