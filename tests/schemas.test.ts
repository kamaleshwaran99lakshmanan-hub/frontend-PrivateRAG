import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { ChatRequestSchema } from '../shared/contracts.js'
import { checkCitations, inlineCitationIds, stripUnknownCitations } from '../server/agent/citations.js'
import { loadConfig } from '../server/config.js'
import { generateStructured, parseJsonReply, toJsonSchema } from '../server/llm/structured.js'
import { GroundedAnswerSchema } from '../server/prompts/groundedQA.js'
import { boundHistory } from '../server/prompts/queryRewrite.js'
import { CitationRegistry } from '../server/rag/contextBuilder.js'
import { makeChunk, ScriptedLlm } from './helpers.js'

const answer = {
  reasoningSummary: 'C1 states it.',
  citations: [{ id: 'C1', quote: 'lasts 24 months' }],
  abstained: false,
  answer: 'It lasts 24 months [C1].',
  confidence: 0.9,
}

describe('GroundedAnswerSchema', () => {
  it('accepts a valid answer', () => expect(GroundedAnswerSchema.parse(answer)).toEqual(answer))
  it.each([
    ['confidence above 1', { ...answer, confidence: 1.2 }],
    ['an empty answer', { ...answer, answer: '' }],
    ['a citation without a quote', { ...answer, citations: [{ id: 'C1' }] }],
    ['a missing field', { ...answer, abstained: undefined }],
  ])('rejects %s', (_, value) => expect(GroundedAnswerSchema.safeParse(value).success).toBe(false))
})

it('toJsonSchema meets strict-mode rules and keeps evidence before the answer', () => {
  const schema = toJsonSchema(GroundedAnswerSchema)
  const keys = Object.keys(schema.properties as object)
  expect(keys.indexOf('citations')).toBeLessThan(keys.indexOf('answer'))
  expect(schema.required).toEqual(keys)
  expect(schema.additionalProperties).toBe(false)
  expect(JSON.stringify(schema)).not.toMatch(/minLength|minimum|maximum|\$schema/)
})

it('toJsonSchema keeps properties that are named like schema keywords', () => {
  const schema = toJsonSchema(z.object({ format: z.string() }))
  expect(schema.properties).toEqual({ format: { type: 'string' } })
})

it('ChatRequestSchema trims the question and rejects blank or system messages', () => {
  expect(ChatRequestSchema.parse({ question: ' hi ' })).toEqual({ question: 'hi', history: [] })
  expect(ChatRequestSchema.safeParse({ question: '  ' }).success).toBe(false)
  expect(ChatRequestSchema.safeParse({ question: 'x', history: [{ role: 'system', content: 'x' }] }).success).toBe(false)
})

describe('generateStructured', () => {
  const schema = z.object({ n: z.number() })
  const run = (llm: ScriptedLlm) =>
    generateStructured(llm, { name: 'n', schema, messages: [{ role: 'user', content: 'go' }] })

  it('shows the model its validation error and accepts the correction', async () => {
    const llm = new ScriptedLlm([{ content: '{"n":"one"}' }, { content: '{"n":1}' }])
    const { value, usage } = await run(llm)
    expect(value).toEqual({ n: 1 })
    expect(usage.totalTokens).toBe(30)
    expect(llm.requests[1]!.messages.at(-1)!.content).toContain('expected number')
    expect(llm.requests.map((r) => r.responseSchema!.enforce)).toEqual([false, true])
  })
  it('gives up after one retry', async () => {
    await expect(run(new ScriptedLlm([{ content: 'no' }, { content: 'still no' }]))).rejects.toMatchObject({
      code: 'llm_invalid_output',
    })
  })
  it('accepts fenced JSON', () => expect(parseJsonReply('```json\n{"n":1}\n```')).toEqual({ n: 1 }))
})

describe('citations', () => {
  const registry = new CitationRegistry()
  registry.register(makeChunk({ chunkIndex: 0, text: 'The seal lasts 24 months.' }))
  registry.register(makeChunk({ chunkIndex: 1, text: 'Out of budget.' }))
  const check = (overrides: Partial<typeof answer>) => checkCitations({ ...answer, ...overrides }, registry, ['C1'])

  it('passes a cited, quoted, verifiable claim', () => {
    expect(check({})).toMatchObject({ valid: ['C1'], issues: [], citations: [{ id: 'C1', quoteVerified: true }] })
  })
  it.each([
    ['an ID that does not exist', { answer: 'Yes [C1][C7].' }, 'C7 is not one of'],
    ['a source that was not in the context', { answer: 'Yes [C1][C2].' }, 'C2 is not one of'],
    ['an invented quote', { citations: [{ id: 'C1', quote: 'lasts 36 months' }] }, 'does not appear'],
    ['a marker without a quote', { citations: [] }, 'has no quote'],
    ['no inline markers', { answer: 'Yes.' }, 'no inline citations'],
  ])('flags %s', (_, overrides, message) => {
    expect(check(overrides).issues.join()).toContain(message)
  })
  it('ignores listed sources the answer never cites', () => {
    const citations = [...answer.citations, { id: 'C2', quote: 'unused' }]
    expect(check({ citations })).toMatchObject({ emitted: ['C1'], valid: ['C1'], issues: [] })
  })
  it('parses grouped markers and removes unknown ones', () => {
    expect(inlineCitationIds('a [C1, C2] b [c3]')).toEqual(['C1', 'C2', 'C3'])
    expect(stripUnknownCitations('a [C1, C9]. b [C9].', ['C1'])).toBe('a [C1]. b.')
  })
})

it('boundHistory keeps the latest turns, oldest first', () => {
  const history = Array.from({ length: 20 }, (_, i) => ({ role: 'user' as const, content: `turn ${i}` }))
  expect(boundHistory(history).map((turn) => turn.content)).toEqual([14, 15, 16, 17, 18, 19].map((i) => `turn ${i}`))
  const [clipped] = boundHistory([{ role: 'assistant', content: 'x'.repeat(5000) }])
  expect(clipped!.content.length).toBeLessThan(1300)
})

describe('loadConfig', () => {
  it('prefers Ollama when both providers are set, unless told otherwise', () => {
    const env = { OPENAI_API_KEY: 'k', OLLAMA_BASE_URL: 'http://localhost:11434/' }
    expect(loadConfig(env).llm).toMatchObject({ kind: 'ollama', baseUrl: 'http://localhost:11434' })
    expect(loadConfig(env).embeddings.kind).toBe('ollama')
    expect(loadConfig({ ...env, LLM_PROVIDER: 'openai' }).llm?.kind).toBe('openai')
  })
  it('uses local embeddings with compatible hosts unless an embedding model is named', () => {
    const env = { OPENAI_API_KEY: 'k', OPENAI_BASE_URL: 'https://api.groq.com/openai/v1' }
    expect(loadConfig(env).embeddings.kind).toBe('local')
    expect(loadConfig({ ...env, OPENAI_EMBEDDING_MODEL: 'e' }).embeddings.kind).toBe('openai')
  })
  it('treats blank values as unset and names bad variables without their values', () => {
    expect(loadConfig({ OPENAI_API_KEY: '', AGENT_MAX_STEPS: '' })).toMatchObject({ llm: null, maxSteps: 4 })
    expect(() => loadConfig({ OPENAI_BASE_URL: 'sk-secret' })).toThrow(/^(?!.*sk-secret).*OPENAI_BASE_URL/)
  })
})
