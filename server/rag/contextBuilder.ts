import type { Chunk } from './types.js'
import { estimateTokens } from './tokenize.js'

/** Assigns `C1`, `C2`… in order of first sight. An ID never changes within a request. */
export class CitationRegistry {
  private readonly ids = new Map<string, string>()
  private readonly chunks = new Map<string, Chunk>()

  register(chunk: Chunk): string {
    const existing = this.ids.get(chunk.chunkId)
    if (existing) return existing
    const id = `C${this.ids.size + 1}`
    this.ids.set(chunk.chunkId, id)
    this.chunks.set(id, chunk)
    return id
  }

  /** Accepts `C1`, `[C1]` or a raw chunk ID, because models use them interchangeably. */
  resolve(reference: string): { citationId: string; chunk: Chunk } | null {
    const cleaned = reference.trim().replace(/^\[|\]$/g, '')
    const citationId = this.chunks.has(cleaned.toUpperCase()) ? cleaned.toUpperCase() : this.ids.get(cleaned)
    return citationId ? { citationId, chunk: this.chunks.get(citationId)! } : null
  }
}

export interface PackedContext {
  text: string
  /** Citation IDs present in `text`, in display order. */
  citationIds: string[]
  usedTokens: number
  budgetTokens: number
  droppedChunks: number
}

/** Source text can't close its own tag or open a fake one. */
const escapeTags = (text: string) => text.replace(/<(\/?)(source|documents)\b/gi, '&lt;$1$2')
const attribute = (value: string) => value.replace(/["<>\n]/g, ' ')

export function renderSource(citationId: string, chunk: Chunk, text = chunk.text): string {
  const page = chunk.page === undefined ? '' : ` page="${chunk.page}"`
  return `<source id="${citationId}" file="${attribute(chunk.filename)}" section="${attribute(chunk.section)}"${page}>\n${escapeTags(text)}\n</source>`
}

/**
 * Packs chunks into a token budget. `ranked` is in priority order: that decides
 * what survives the budget. Survivors are then shown in document order, with text
 * already shown by the previous chunk (the sliding-window overlap) removed.
 */
export function buildContext(ranked: Chunk[], registry: CitationRegistry, budgetTokens: number): PackedContext {
  const unique = [...new Map(ranked.map((chunk) => [chunk.chunkId, chunk])).values()]
  const docOrder = new Map<string, number>()
  for (const chunk of unique) if (!docOrder.has(chunk.docId)) docOrder.set(chunk.docId, docOrder.size)

  const selected: Chunk[] = []
  let reserved = 0
  for (const chunk of unique) {
    // Costed before overlap removal, so the packed result can only come in under budget.
    const cost = estimateTokens(renderSource(registry.register(chunk), chunk)) + 1
    if (reserved + cost > budgetTokens) continue
    reserved += cost
    selected.push(chunk)
  }
  selected.sort((a, b) => docOrder.get(a.docId)! - docOrder.get(b.docId)! || a.chunkIndex - b.chunkIndex)

  const blocks: string[] = []
  const citationIds: string[] = []
  let previous: Chunk | undefined
  for (const chunk of selected) {
    const [start, end] = chunk.charRange
    const shownUntil = previous?.docId === chunk.docId ? previous.charRange[1] : start
    if (shownUntil >= end) continue
    const citationId = registry.register(chunk)
    blocks.push(renderSource(citationId, chunk, chunk.text.slice(Math.max(0, shownUntil - start)).trimStart()))
    citationIds.push(citationId)
    previous = chunk
  }
  const text = blocks.join('\n')
  return {
    text,
    citationIds,
    usedTokens: estimateTokens(text),
    budgetTokens,
    droppedChunks: unique.length - citationIds.length,
  }
}
