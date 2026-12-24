import type { Citation } from '../../shared/contracts.js'
import type { GroundedAnswer } from '../prompts/groundedQA.js'
import type { CitationRegistry } from '../rag/contextBuilder.js'
import { quoteExists } from '../rag/quotes.js'

const INLINE = /\[\s*(C\d+(?:\s*,\s*C\d+)*)\s*\]/gi

export function inlineCitationIds(answer: string): string[] {
  return [...new Set([...answer.matchAll(INLINE)].flatMap((m) => m[1]!.toUpperCase().split(/\s*,\s*/)))]
}

/** `[C1, C2]` → `[C1][C2]`, so the UI has a single form to render. */
const normalizeInline = (answer: string) =>
  answer.replace(INLINE, (_, ids: string) => ids.toUpperCase().split(/\s*,\s*/).map((id) => `[${id}]`).join(''))

export interface CitationCheck {
  emitted: string[]
  valid: string[]
  issues: string[]
  citations: Citation[]
}

/**
 * Deterministic audit of an answer. A citation is valid when its ID was in the
 * context, it has an inline marker, and its quote occurs in the source chunk.
 */
export function checkCitations(
  answer: GroundedAnswer,
  registry: CitationRegistry,
  contextIds: string[],
): CitationCheck {
  const inline = inlineCitationIds(answer.answer)
  const quotes = new Map<string, string[]>()
  for (const { id, quote } of answer.citations) {
    const key = id.trim().replace(/^\[|\]$/g, '').toUpperCase()
    quotes.set(key, [...(quotes.get(key) ?? []), quote])
  }
  const emitted = [...new Set([...inline, ...quotes.keys()])]
  if (answer.abstained) return { emitted: [], valid: [], issues: [], citations: [] }

  const issues: string[] = []
  const valid: string[] = []
  const citations: Citation[] = []
  if (inline.length === 0) issues.push('The answer has no inline citations such as [C1].')

  for (const id of emitted) {
    const source = contextIds.includes(id) ? registry.resolve(id) : null
    if (!source) {
      issues.push(`${id} is not one of the supplied sources.`)
      continue
    }
    if (!inline.includes(id)) {
      issues.push(`${id} is listed in "citations" but never cited in the answer.`)
      continue
    }
    const candidates = quotes.get(id) ?? []
    const verified = candidates.find((quote) => quoteExists(quote, source.chunk.text))
    if (verified !== undefined) valid.push(id)
    else if (candidates.length === 0) issues.push(`${id} is cited but has no quote in "citations".`)
    else issues.push(`The quote for ${id} does not appear word for word in that source.`)

    const { chunkId, docId, filename, section, page, charRange } = source.chunk
    citations.push({
      id, chunkId, docId, filename, section, page, charRange,
      quote: verified ?? candidates[0] ?? '',
      quoteVerified: verified !== undefined,
    })
  }
  return { emitted, valid, issues, citations }
}

/** Removes markers for sources that don't exist, so the UI never shows a dead citation. */
export function stripUnknownCitations(answer: string, knownIds: string[]): string {
  return normalizeInline(answer)
    .replace(/\s*\[(C\d+)\]/g, (marker, id: string) => (knownIds.includes(id) ? marker : ''))
    .trim()
}
