import type { Embedder } from '../llm/types.js'
import { bm25Scores } from './bm25.js'
import { indexText } from './ingest.js'
import type { IndexedChunk, RetrievedChunk } from './types.js'

/** Standard RRF damping constant (Cormack et al., 2009). */
export const RRF_K = 60
/** Each retriever contributes this many candidates before fusion. */
const CANDIDATE_POOL = 20

export type RetrievalMode = 'hybrid' | 'dense' | 'bm25'

export function cosineSimilarity(a: number[], b: number[]): number {
  let dot = 0
  let normA = 0
  let normB = 0
  for (let i = 0; i < a.length; i++) {
    dot += a[i]! * b[i]!
    normA += a[i]! ** 2
    normB += b[i]! ** 2
  }
  const denominator = Math.sqrt(normA) * Math.sqrt(normB)
  return denominator === 0 ? 0 : dot / denominator
}

/** Fuses ranked ID lists by rank alone, so the lists' score scales never have to be comparable. */
export function reciprocalRankFusion(rankings: string[][], k = RRF_K): Map<string, number> {
  const scores = new Map<string, number>()
  for (const ranking of rankings) {
    ranking.forEach((id, index) => scores.set(id, (scores.get(id) ?? 0) + 1 / (k + index + 1)))
  }
  return scores
}

export async function retrieve(
  query: string,
  chunks: IndexedChunk[],
  embedder: Embedder,
  options: { topK: number; mode?: RetrievalMode },
): Promise<RetrievedChunk[]> {
  if (chunks.length === 0) return []
  const mode = options.mode ?? 'hybrid'

  const dense = new Map<string, number>()
  if (mode !== 'bm25') {
    const [queryVector] = await embedder.embed([query], 'query')
    for (const chunk of chunks) dense.set(chunk.chunkId, cosineSimilarity(queryVector!, chunk.vector))
  }
  const lexical = new Map<string, number>()
  if (mode !== 'dense') {
    bm25Scores(query, chunks.map(indexText)).forEach((score, index) => {
      // No shared term means no lexical evidence, so the chunk gets no rank at all.
      if (score > 0) lexical.set(chunks[index]!.chunkId, score)
    })
  }

  const rank = (scores: Map<string, number>) =>
    [...scores.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, CANDIDATE_POOL)
      .map(([id]) => id)
  const denseRanking = rank(dense)
  const lexicalRanking = rank(lexical)
  const fused = reciprocalRankFusion([denseRanking, lexicalRanking])

  const byId = new Map(chunks.map((chunk) => [chunk.chunkId, chunk]))
  const rankOf = (ranking: string[], id: string) => {
    const index = ranking.indexOf(id)
    return index === -1 ? null : index + 1
  }
  return [...fused.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, options.topK)
    .map(([id, rrf]) => ({
      chunk: byId.get(id)!,
      scores: {
        rrf,
        dense: dense.get(id) ?? null,
        denseRank: rankOf(denseRanking, id),
        bm25: lexical.get(id) ?? null,
        bm25Rank: rankOf(lexicalRanking, id),
      },
    }))
}
