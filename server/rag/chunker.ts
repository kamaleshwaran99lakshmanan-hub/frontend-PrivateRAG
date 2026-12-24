import { estimateTokens } from './tokenize.js'
import type { ParsedDocument } from './parser.js'
import type { Chunk } from './types.js'

export interface ChunkOptions {
  chunkSizeTokens: number
  overlapTokens: number
}

interface Section {
  path: string
  start: number
  /** Where the text below the heading(s) begins. */
  bodyStart: number
  end: number
}

interface Line {
  start: number
  end: number
  text: string
}

/**
 * Structure-aware chunking.
 *
 * 1. Split on headings, so a chunk never spans two sections.
 * 2. Pack whole blocks (paragraphs, tables, fenced code) up to the size limit.
 * 3. A block that is too big alone falls back to a sliding window that prefers
 *    line, then sentence, then word boundaries.
 *
 * Every chunk is an exact slice of the source text. That invariant is what makes
 * citations highlightable and `verify_quote` deterministic.
 */
export function chunkDocument(
  doc: ParsedDocument & { docId: string; filename: string },
  options: ChunkOptions,
): Chunk[] {
  const chunks: Chunk[] = []
  for (const section of splitSections(doc.text, doc.mimeType === 'text/markdown')) {
    for (const [start, end] of splitSection(doc.text, section, options)) {
      const chunkIndex = chunks.length
      chunks.push({
        chunkId: `${doc.docId}:${chunkIndex}`,
        docId: doc.docId,
        filename: doc.filename,
        section: section.path,
        chunkIndex,
        charRange: [start, end],
        ...(doc.pageStarts && { page: pageAt(doc.pageStarts, start) }),
        text: doc.text.slice(start, end),
      })
    }
  }
  return chunks
}

function pageAt(pageStarts: number[], offset: number): number {
  let page = 1
  pageStarts.forEach((start, index) => {
    if (start <= offset) page = index + 1
  })
  return page
}

function linesOf(text: string, from = 0, to = text.length): Line[] {
  const lines: Line[] = []
  let start = from
  while (start < to) {
    const newline = text.indexOf('\n', start)
    const end = newline === -1 || newline >= to ? to : newline
    lines.push({ start, end, text: text.slice(start, end) })
    start = end + 1
  }
  return lines
}

const isFence = (line: string) => /^\s{0,3}(```|~~~)/.test(line)

/** Level and title if the line is a heading. Plain text and PDFs have no markup, so numbering is the signal. */
function parseHeading(line: string, markdown: boolean): { level: number; title: string } | null {
  if (markdown) {
    const match = /^(#{1,6})\s+(.+?)\s*#*$/.exec(line)
    return match ? { level: match[1]!.length, title: match[2]! } : null
  }
  const text = line.trim()
  if (text.length < 3 || text.length > 90 || /[.;,:]$/.test(text)) return null
  const numbered = /^(\d+(?:\.\d+)*)\.?\s+\p{Lu}/u.exec(text)
  if (numbered) return { level: numbered[1]!.split('.').length + 1, title: text }
  if (/^(chapter|section|part|article|appendix|annex(?:ure)?|schedule)\s+[\dA-Z]+\b/i.test(text)) {
    return { level: 1, title: text }
  }
  const isCaps = text === text.toUpperCase() && /\p{Lu}{3}/u.test(text) && !/[|\t]/.test(text)
  return isCaps ? { level: 1, title: text } : null
}

function splitSections(text: string, markdown: boolean): Section[] {
  const sections: Section[] = []
  const stack: { level: number; title: string }[] = []
  let current: Section & { hasBody: boolean } = { path: '', start: 0, bodyStart: 0, end: 0, hasBody: false }
  let inFence = false

  for (const line of linesOf(text)) {
    if (markdown && isFence(line.text)) inFence = !inFence
    const heading = inFence ? null : parseHeading(line.text, markdown)
    if (heading) {
      while (stack.length && stack.at(-1)!.level >= heading.level) stack.pop()
      stack.push(heading)
      const path = stack.map((entry) => entry.title).join(' > ')
      if (current.hasBody) {
        sections.push(current)
        current = { path, start: line.start, bodyStart: line.end, end: line.end, hasBody: false }
      } else {
        // A heading with no body of its own is kept with the text that follows it.
        current.path = path
        current.bodyStart = line.end
      }
    } else if (line.text.trim()) {
      current.hasBody = true
    }
    current.end = line.end
  }
  if (text.slice(current.start, current.end).trim()) sections.push(current)
  return sections
}

/** Offsets where a block ends: blank lines outside code fences, plus the end of the range. */
function blockEnds(text: string, start: number, end: number): number[] {
  const ends: number[] = []
  let inFence = false
  let lastContentEnd = start
  for (const line of linesOf(text, start, end)) {
    if (isFence(line.text)) inFence = !inFence
    if (line.text.trim()) lastContentEnd = line.end
    else if (!inFence && lastContentEnd > (ends.at(-1) ?? start)) ends.push(lastContentEnd)
  }
  if (lastContentEnd > (ends.at(-1) ?? start)) ends.push(lastContentEnd)
  return ends
}

function splitSection(text: string, section: Section, options: ChunkOptions): [number, number][] {
  const { start: from, bodyStart, end: to } = section
  // Never break right after the heading: a chunk of only a heading matches queries but answers nothing.
  const ends = blockEnds(text, from, to).filter((end) => end > bodyStart)
  const finalEnd = ends.at(-1)
  if (finalEnd === undefined) return []

  const ranges: [number, number][] = []
  let start = skipSpace(text, from, finalEnd)
  while (start < finalEnd) {
    const limit = furthestWithin(text, start, finalEnd, options.chunkSizeTokens)
    const end =
      limit >= finalEnd ? finalEnd : (ends.findLast((e) => e > start && e <= limit) ?? softBreak(text, start, limit))
    ranges.push([start, end])
    if (end >= finalEnd) break
    start = overlapStart(text, start, end, options.overlapTokens)
  }
  return ranges
}

/** Largest end offset whose slice fits the token limit (binary search over a monotonic estimate). */
function furthestWithin(text: string, start: number, end: number, maxTokens: number): number {
  let low = start + 1
  let high = Math.min(end, start + maxTokens * 4)
  while (low < high) {
    const middle = Math.ceil((low + high) / 2)
    if (estimateTokens(text.slice(start, middle)) <= maxTokens) low = middle
    else high = middle - 1
  }
  return low
}

/** Best break at or before `limit`: line, then sentence, then word. Ignores breaks that leave a tiny chunk. */
function softBreak(text: string, start: number, limit: number): number {
  const window = text.slice(start, limit)
  const minimum = Math.floor(window.length / 2)
  for (const pattern of [/\n/g, /[.!?]["')\]]?(?=\s)/g, /\s/g]) {
    let best = -1
    for (const match of window.matchAll(pattern)) {
      best = match.index + (match[0].trim() ? match[0].length : 0)
    }
    if (best > minimum) return start + best
  }
  return limit
}

/** Start of the next chunk: up to `overlapTokens` before `end`, snapped forward to a clean boundary. */
function overlapStart(text: string, start: number, end: number, overlapTokens: number): number {
  const next = skipSpace(text, end, text.length)
  if (overlapTokens === 0) return next
  let low = Math.max(start + 1, end - overlapTokens * 4)
  while (low < end && estimateTokens(text.slice(low, end)) > overlapTokens) low++

  const tail = text.slice(low, end)
  const boundary = /(?:\n|[.!?]["')\]]?\s)\s*(?=\S)/.exec(tail) ?? /\s+(?=\S)/.exec(tail)
  return boundary ? low + boundary.index + boundary[0].length : next
}

function skipSpace(text: string, from: number, to: number): number {
  let offset = from
  while (offset < to && /\s/.test(text[offset]!)) offset++
  return offset
}
