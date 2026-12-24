import { beforeAll, describe, expect, it } from 'vitest'
import { runAgent } from '../server/agent/agent.js'
import type { LlmProvider } from '../server/llm/types.js'
import type { StoredDocument } from '../server/rag/types.js'
import { embedder, ingestText, ScriptedLlm } from './helpers.js'

let doc: StoredDocument
beforeAll(async () => {
  doc = await ingestText('pump.md', '# Warranty\n\nThe pump warranty is 24 months.\n\n# Power\n\nThe pump draws 300 W.')
})

const run = (llm: LlmProvider, extra = {}) =>
  runAgent({ llm, embedder, documents: [doc], question: 'How long is the pump warranty?', maxSteps: 4, contextBudgetTokens: 1000, ...extra })

const search = (query: string, id = 'call') => ({ toolCalls: [{ id, name: 'search_documents', arguments: { query } }] })
const DONE = { content: 'DONE' }
const reply = (overrides = {}) => ({
  content: JSON.stringify({
    reasoningSummary: 'Stated directly.',
    citations: [{ id: 'C1', quote: 'warranty is 24 months' }],
    abstained: false,
    answer: '24 months [C1].',
    confidence: 0.9,
    ...overrides,
  }),
})

describe('runAgent', () => {
  it('searches, answers with a verified citation and records what happened', async () => {
    const llm = new ScriptedLlm([search('pump warranty'), DONE, reply()])
    const { answer, citations, trace } = await run(llm)
    expect(answer).toBe('24 months [C1].')
    expect(citations[0]).toMatchObject({ id: 'C1', section: 'Warranty', quoteVerified: true })
    expect(trace).toMatchObject({ steps: 1, stopReason: 'model_finished', usage: { totalTokens: 45 } })
    expect(trace.toolCalls).toMatchObject([{ tool: 'search_documents', initiator: 'model', ok: true }])
    expect(trace.citationAudit).toEqual({ emitted: 1, valid: 1, issues: [], repaired: false, withheld: false, uncited: false })
    expect(trace.chunks.find((c) => c.citationId === 'C1')).toMatchObject({ cited: true, inContext: true })
    // The planner sees the tool result as a reply to its own call.
    expect(llm.requests[1]!.messages.at(-1)).toMatchObject({ role: 'tool', toolCallId: 'call' })
  })

  it('stops at maxSteps even if the model never stops calling tools', async () => {
    const llm = new ScriptedLlm([search('a1'), search('b2'), reply()])
    const { trace } = await run(llm, { maxSteps: 2 })
    expect(trace).toMatchObject({ steps: 2, stopReason: 'max_steps' })
  })

  it('searches on the model\'s behalf when it does not, and says so in the trace', async () => {
    const { trace } = await run(new ScriptedLlm([{ content: 'It is 24 months.' }, reply()]))
    expect(trace.stopReason).toBe('no_tool_calls')
    expect(trace.toolCalls).toMatchObject([{ tool: 'search_documents', initiator: 'orchestrator' }])
  })

  it('returns tool errors to the model and does not repeat identical calls', async () => {
    const bad = { toolCalls: [{ id: 'x', name: 'search_documents', arguments: {} }] }
    const llm = new ScriptedLlm([bad, search('pump warranty'), search('pump warranty'), DONE, reply()])
    const { trace } = await run(llm)
    expect(trace.toolCalls.map((call) => call.ok)).toEqual([false, true])
    expect(llm.requests[1]!.messages.at(-1)!.content).toContain('Invalid arguments')
    expect(llm.requests[3]!.messages.at(-1)!.content).toContain('already made this exact call')
  })

  it('has the model repair an invented quote, and still reports the first draft', async () => {
    const invented = reply({ citations: [{ id: 'C1', quote: 'warranty is 36 months' }] })
    const llm = new ScriptedLlm([search('pump warranty'), DONE, invented, reply()])
    const { citations, trace } = await run(llm)
    expect(citations[0]!.quoteVerified).toBe(true)
    expect(trace.citationAudit).toMatchObject({ emitted: 1, valid: 0, repaired: true })
    expect(llm.requests.at(-1)!.messages.at(-1)!.content).toContain('does not appear word for word')
  })

  it('adds a forgotten marker when the listed quote verifies, without another model call', async () => {
    const llm = new ScriptedLlm([search('pump warranty'), DONE, reply({ answer: '24 months.' })])
    const { answer, citations, trace } = await run(llm)
    expect(answer).toBe('24 months [C1].')
    expect(citations).toMatchObject([{ id: 'C1', quoteVerified: true }])
    expect(trace.citationAudit).toMatchObject({ emitted: 0, uncited: true, withheld: false })
  })

  it('does not add a marker for a quote that is not in the source', async () => {
    const invented = reply({ answer: '36 months.', citations: [{ id: 'C1', quote: '36 months' }] })
    const { abstained, trace } = await run(new ScriptedLlm([search('pump warranty'), DONE, invented, invented]))
    expect(abstained).toBe(true)
    expect(trace.citationAudit).toMatchObject({ uncited: true, withheld: true })
  })

  it('keeps a draft with verified citations over a repair that has none', async () => {
    const mixed = reply({ answer: '24 months [C1], extendable [C9].' })
    const worse = reply({ citations: [{ id: 'C1', quote: 'made up' }] })
    const { answer, abstained, trace } = await run(new ScriptedLlm([search('pump warranty'), DONE, mixed, worse]))
    expect(abstained).toBe(false)
    expect(answer).toBe('24 months [C1], extendable.')
    expect(trace.citationAudit).toMatchObject({ emitted: 2, valid: 1, repaired: false })
  })

  it('withholds an answer whose citations never verify', async () => {
    const invented = reply({ answer: 'Forever [C9].', citations: [{ id: 'C9', quote: 'forever' }] })
    const result = await run(new ScriptedLlm([search('pump warranty'), DONE, invented, invented]))
    expect(result).toMatchObject({ abstained: true, citations: [], confidence: 0 })
    expect(result.answer).not.toContain('Forever')
    expect(result.trace.citationAudit.withheld).toBe(true)
  })

  it('rewrites only follow-ups, and searches with the rewritten query', async () => {
    const llm = new ScriptedLlm([
      { content: '{"standaloneQuery":"What power does the pump draw?"}' },
      { content: 'skip' },
      reply({ answer: '300 W [C1].', citations: [{ id: 'C1', quote: 'draws 300 W' }] }),
    ])
    const { trace } = await run(llm, {
      question: 'And its power?',
      history: [{ role: 'user', content: 'How long is the pump warranty?' }, { role: 'assistant', content: '24 months [C1].' }],
    })
    expect(trace.originalQuery).toBe('And its power?')
    expect(trace.toolCalls[0]!.args).toMatchObject({ query: 'What power does the pump draw?' })
    expect(trace.llmCalls.map((call) => call.purpose)).toEqual(['query_rewrite', 'tool_planning', 'grounded_answer'])
  })
})
