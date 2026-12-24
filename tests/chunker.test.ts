import { describe, expect, it } from 'vitest'
import { chunkDocument } from '../server/rag/chunker.js'
import { estimateTokens } from '../server/rag/tokenize.js'

const chunk = (text: string, options = {}, mimeType = 'text/markdown') =>
  chunkDocument(
    { text, mimeType, docId: 'd', filename: 'd.md' },
    { chunkSizeTokens: 50, overlapTokens: 10, ...options },
  )
const sentences = (count: number) =>
  Array.from({ length: count }, (_, i) => `Sentence number ${i} talks about item ${i}.`).join(' ')

describe('chunkDocument', () => {
  it('makes every chunk an exact slice of the source, within the size limit', () => {
    const text = `# A\n\n${sentences(40)}\n\n## B\n\n${'word '.repeat(300)}\n\n## C\n\n${'x'.repeat(900)}\n`
    const chunks = chunk(text)
    expect(chunks.length).toBeGreaterThan(5)
    for (const c of chunks) {
      expect(c.text).toBe(text.slice(...c.charRange))
      expect(estimateTokens(c.text)).toBeLessThanOrEqual(50)
    }
    expect(chunks.map((c) => c.chunkIndex)).toEqual(chunks.map((_, i) => i))
  })

  it('loses no non-whitespace text', () => {
    const text = `Intro.\n\n# A\n\n${sentences(30)}\n\n# B\n\n${'y'.repeat(700)}\n\n- last item`
    const covered = new Set<number>()
    for (const { charRange } of chunk(text)) for (let i = charRange[0]; i < charRange[1]; i++) covered.add(i)
    const missing = [...text].filter((char, i) => /\S/.test(char) && !covered.has(i))
    expect(missing).toEqual([])
  })

  it('never crosses a heading, and records the heading path', () => {
    const chunks = chunk('# Guide\n\n## Setup\n\nInstall it.\n\n### Linux\n\nUse apt.\n\n## Usage\n\nRun it.')
    expect(chunks.map((c) => c.section)).toEqual(['Guide > Setup', 'Guide > Setup > Linux', 'Guide > Usage'])
    expect(chunks[0]!.text).toContain('Install it.')
    expect(chunks[0]!.text).not.toContain('Use apt.')
  })

  it('overlaps consecutive windows of a long block but never two sections', () => {
    const chunks = chunk(`# A\n\n${sentences(40)}\n\n# B\n\nShort.`)
    const windows = chunks.filter((c) => c.section === 'A')
    for (let i = 1; i < windows.length; i++) {
      const overlap = windows[i - 1]!.charRange[1] - windows[i]!.charRange[0]
      expect(overlap).toBeGreaterThan(0)
      expect(windows[i]!.text).toMatch(/^Sentence number/)
    }
    expect(chunks.at(-1)!.text).toBe('# B\n\nShort.')
  })

  it('leaves no overlap when it is set to zero', () => {
    const chunks = chunk(sentences(40), { overlapTokens: 0 })
    for (let i = 1; i < chunks.length; i++) {
      expect(chunks[i]!.charRange[0]).toBeGreaterThanOrEqual(chunks[i - 1]!.charRange[1])
    }
  })

  it('ignores "#" lines inside code fences', () => {
    const chunks = chunk('# Real\n\n```sh\n# not a heading\nls\n```\n')
    expect(chunks).toHaveLength(1)
    expect(chunks[0]!.section).toBe('Real')
  })

  it('finds numbered and all-caps headings in plain text', () => {
    const chunks = chunk('1. Scope\nApplies to all staff.\n\n2. Duties\nReport faults.\n\nANNEX RATES\nTen.', {}, 'text/plain')
    expect(chunks.map((c) => c.section)).toEqual(['1. Scope', '2. Duties', 'ANNEX RATES'])
  })

  it('records the PDF page a chunk starts on', () => {
    const text = `${sentences(5)}\n\n${sentences(5)}`
    const chunks = chunkDocument(
      { text, mimeType: 'application/pdf', pageStarts: [0, text.indexOf('\n\n') + 2], docId: 'd', filename: 'd.pdf' },
      { chunkSizeTokens: 50, overlapTokens: 0 },
    )
    expect(chunks[0]!.page).toBe(1)
    expect(chunks.at(-1)!.page).toBe(2)
  })
})
