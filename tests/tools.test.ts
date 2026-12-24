import { beforeEach, describe, expect, it } from 'vitest'
import { executeTool, TOOL_SPECS, ToolContext } from '../server/agent/tools.js'
import { quoteExists } from '../server/rag/quotes.js'
import type { StoredDocument } from '../server/rag/types.js'
import { embedder, ingestText } from './helpers.js'

let manual: StoredDocument
let policy: StoredDocument
let context: ToolContext

beforeEach(async () => {
  manual = await ingestText('manual.md', '# Pump\n\nThe pump warranty is 24 months.\n\n# Motor\n\nThe motor draws 15 A.\n\n# Fan\n\nThe fan is quiet.')
  policy = await ingestText('policy.md', '# Leave\n\nStaff get 25 days of leave.')
  context = new ToolContext([manual, policy], embedder)
})

describe('quoteExists', () => {
  const source = 'The **uplink** uses\nMQTT over “TLS 1.3” – on port 8883, up to 15%.'
  it.each([
    ['uplink uses MQTT over "TLS 1.3" - on port 8883'],
    ['THE UPLINK'],
    ['"up to 15%."'],
  ])('accepts %s', (quote) => expect(quoteExists(quote, source)).toBe(true))
  it.each([
    ['uses MQTT over TLS 1.2', 'a changed number'],
    ['uplink MQTT', 'words left out'],
    ['port 888', 'a cut-off number'],
    ['5%.', 'part of a larger number'],
    ['', 'an empty quote'],
  ])('rejects %j (%s)', (quote) => expect(quoteExists(quote, source)).toBe(false))
  it('accepts a quote that ends mid-sentence with a full stop', () => {
    expect(quoteExists('Down for 15 seconds.', 'down for 15 seconds, and back')).toBe(true)
    expect(quoteExists('Down for 15 seconds.', 'down for 150 seconds')).toBe(false)
  })
  it('ignores table borders', () => {
    expect(quoteExists('S1 Production data is lost 4 hours', '| S1 | Production data is lost | 4 hours |')).toBe(true)
  })
  it('does not match the fraction of a decimal', () => {
    expect(quoteExists('5 hours', 'It lasts 0.5 hours.')).toBe(false)
  })
})

describe('verify_quote', () => {
  it('checks the quote against the cited chunk only', async () => {
    await executeTool('search_documents', { query: 'pump warranty' }, context)
    const verify = async (quote: string) =>
      JSON.parse((await executeTool('verify_quote', { chunkId: 'C1', quote }, context)).content)
    expect(await verify('warranty is 24 months')).toEqual({ source: 'C1', found: true })
    expect(await verify('motor draws 15 A')).toEqual({ source: 'C1', found: false })
  })
  it('reports an unknown source as an error the model can act on', async () => {
    const outcome = await executeTool('verify_quote', { chunkId: 'C9', quote: 'anything' }, context)
    expect(outcome).toMatchObject({ ok: false, content: expect.stringContaining('Unknown source') })
  })
})

describe('argument validation', () => {
  it.each([
    ['search_documents', {}],
    ['search_documents', { query: 'x y', topK: 99 }],
    ['search_documents', 'not json'],
    ['get_neighbor_chunks', { docId: 'a', chunkIndex: -1 }],
    ['verify_quote', { chunkId: 'C1' }],
  ])('%s rejects %j without throwing', async (name, args) => {
    const outcome = await executeTool(name, args, context)
    expect(outcome).toMatchObject({ ok: false, content: expect.stringMatching(/^ERROR: Invalid arguments/) })
  })
  it('rejects tools that do not exist', async () => {
    expect((await executeTool('delete_everything', {}, context)).ok).toBe(false)
  })
  it('fills in defaults and accepts numbers sent as strings', async () => {
    expect((await executeTool('search_documents', { query: 'pump' }, context)).args).toEqual({ query: 'pump', topK: 5 })
    expect((await executeTool('search_documents', { query: 'pump', topK: '2' }, context)).args).toMatchObject({ topK: 2 })
  })
  it('publishes a schema per tool in which defaulted fields are optional', () => {
    expect(TOOL_SPECS.map((spec) => spec.name)).toEqual([
      'search_documents', 'get_neighbor_chunks', 'list_documents', 'verify_quote',
    ])
    expect(TOOL_SPECS[0]!.parameters.required).toEqual(['query'])
  })
})

describe('retrieval tools', () => {
  it('filters by document id or filename', async () => {
    for (const filterDocId of [policy.summary.docId, 'policy.md']) {
      const fresh = new ToolContext([manual, policy], embedder)
      await executeTool('search_documents', { query: 'pump warranty', filterDocId }, fresh)
      expect([...fresh.evidence.values()].every((e) => e.chunk.filename === 'policy.md')).toBe(true)
    }
  })
  it('cannot leave the document the user scoped the chat to', async () => {
    const scoped = new ToolContext([manual, policy], embedder, policy.summary.docId)
    await executeTool('search_documents', { query: 'pump warranty' }, scoped)
    expect([...scoped.evidence.values()].some((e) => e.chunk.filename === 'manual.md')).toBe(false)
    expect((await executeTool('search_documents', { query: 'pump', filterDocId: manual.summary.docId }, scoped)).ok).toBe(false)
    expect((await executeTool('list_documents', {}, scoped)).content).not.toContain('manual.md')
  })
  it('returns the chunks on either side', async () => {
    const outcome = await executeTool('get_neighbor_chunks', { docId: manual.summary.docId, chunkIndex: 1 }, context)
    expect(outcome.content).toContain('24 months')
    expect(outcome.content).toContain('quiet')
    expect(outcome.content).not.toContain('15 A')
  })
})
