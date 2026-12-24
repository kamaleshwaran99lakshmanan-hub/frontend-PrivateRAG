import { afterEach, expect, it, vi } from 'vitest'
import { OllamaProvider } from '../server/llm/ollama.js'
import { OpenAiProvider } from '../server/llm/openai.js'
import { TOOL_SPECS } from '../server/agent/tools.js'

afterEach(() => vi.unstubAllGlobals())

/** Replaces fetch with fixed replies and returns the request bodies it received. */
function stubFetch(...responses: { status?: number; body: unknown }[]) {
  const bodies: Record<string, unknown>[] = []
  vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
    bodies.push(JSON.parse(init.body as string))
    const next = responses.shift()!
    return Response.json(next.body, { status: next.status ?? 200 })
  })
  return bodies
}

const messages = [{ role: 'user' as const, content: 'hi' }]
const openai = () => new OpenAiProvider({ apiKey: 'k', baseUrl: 'https://llm.test/v1', model: 'm', timeoutMs: 1000 })
const ollama = () => new OllamaProvider({ baseUrl: 'http://ollama.test', model: 'm', numCtx: 4096, timeoutMs: 1000 })

it('parses OpenAI tool calls and usage', async () => {
  const bodies = stubFetch({
    body: {
      choices: [{ message: { content: null, tool_calls: [{ id: '1', type: 'function', function: { name: 'search_documents', arguments: '{"query":"x"}' } }] } }],
      usage: { prompt_tokens: 7, completion_tokens: 3 },
    },
  })
  const result = await openai().chat({ messages, tools: TOOL_SPECS, toolChoice: 'required' })
  expect(result.toolCalls).toEqual([{ id: '1', name: 'search_documents', arguments: { query: 'x' } }])
  expect(result.usage.totalTokens).toBe(10)
  expect(bodies[0]).toMatchObject({ tool_choice: 'required', tools: expect.any(Array) })
})

it('drops request features an OpenAI-compatible server rejects, and remembers', async () => {
  const ok = { body: { choices: [{ message: { content: '{}' } }] } }
  const bodies = stubFetch(
    { status: 400, body: { error: { message: "Unsupported parameter: 'max_tokens'. Use 'max_completion_tokens'." } } },
    { status: 400, body: { error: { message: 'response_format json_schema is not supported' } } },
    ok,
    ok,
  )
  const provider = openai()
  const params = { messages, maxTokens: 5, responseSchema: { name: 'n', schema: {}, enforce: true } }
  await provider.chat(params)
  await provider.chat(params)
  expect(bodies).toHaveLength(4)
  expect(bodies[3]).toMatchObject({ max_completion_tokens: 5, response_format: { type: 'json_object' } })
})

it('does not leak upstream error bodies', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  stubFetch({ status: 401, body: { error: { message: 'Incorrect API key sk-secret' } } })
  await expect(openai().chat({ messages })).rejects.toThrow(/^(?!.*sk-secret).*rejected the server's credentials/)
})

it('sends Ollama its context size and only enforces the grammar on request', async () => {
  const reply = { body: { message: { content: '{}' }, prompt_eval_count: 4, eval_count: 2 } }
  const bodies = stubFetch(reply, reply)
  const schema = { type: 'object' }
  await ollama().chat({ messages, responseSchema: { name: 'n', schema, enforce: false } })
  const result = await ollama().chat({ messages, responseSchema: { name: 'n', schema, enforce: true } })
  expect(bodies[0]).toMatchObject({ format: 'json', options: { num_ctx: 4096 } })
  expect(bodies[1]).toMatchObject({ format: schema })
  expect(result.usage).toEqual({ promptTokens: 4, completionTokens: 2, totalTokens: 6 })
})
