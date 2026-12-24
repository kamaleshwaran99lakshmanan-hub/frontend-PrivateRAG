/** Any server that speaks the OpenAI REST dialect: OpenAI, Groq, OpenRouter, vLLM, LM Studio… */
import { z } from 'zod'
import { AppError } from '../errors.js'
import { postJson, UpstreamError } from './http.js'
import type { ChatParams, ChatResult, Embedder, LlmMessage, LlmProvider } from './types.js'

const CompletionSchema = z.object({
  choices: z
    .array(
      z.object({
        message: z.object({
          content: z.string().nullish(),
          tool_calls: z
            .array(z.object({ id: z.string(), function: z.object({ name: z.string(), arguments: z.string() }) }))
            .nullish(),
        }),
      }),
    )
    .min(1),
  usage: z.object({ prompt_tokens: z.number(), completion_tokens: z.number() }).nullish(),
})

const EmbeddingSchema = z.object({
  data: z.array(z.object({ index: z.number(), embedding: z.array(z.number()) })),
})

interface OpenAiOptions {
  apiKey: string
  baseUrl: string
  model: string
  timeoutMs: number
}

function toWire(message: LlmMessage) {
  if (message.role === 'tool') {
    return { role: 'tool', tool_call_id: message.toolCallId, content: message.content }
  }
  if (message.role === 'assistant' && message.toolCalls?.length) {
    return {
      role: 'assistant',
      content: message.content || null,
      tool_calls: message.toolCalls.map((call) => ({
        id: call.id,
        type: 'function',
        function: {
          name: call.name,
          arguments: typeof call.arguments === 'string' ? call.arguments : JSON.stringify(call.arguments),
        },
      })),
    }
  }
  return { role: message.role, content: message.content }
}

/** Unparseable arguments are passed through as text so schema validation can report them to the model. */
export function parseArguments(raw: string): unknown {
  try {
    return JSON.parse(raw || '{}')
  } catch {
    return raw
  }
}

/** Optional request features that not every "compatible" server or model accepts. */
type Feature = 'temperature' | 'max_tokens' | 'tool_choice' | 'json_schema' | 'json_object'

export class OpenAiProvider implements LlmProvider {
  readonly name: string
  readonly model: string
  /** Features this endpoint has rejected, remembered so each is only probed once. */
  private readonly unsupported = new Set<Feature>()

  constructor(private readonly options: OpenAiOptions) {
    this.name = `openai-compatible (${new URL(options.baseUrl).host})`
    this.model = options.model
  }

  async chat(params: ChatParams): Promise<ChatResult> {
    for (;;) {
      const body = this.buildBody(params)
      try {
        const raw = await postJson(`${this.options.baseUrl}/chat/completions`, body, {
          provider: this.name,
          headers: { authorization: `Bearer ${this.options.apiKey}` },
          timeoutMs: this.options.timeoutMs,
        })
        return this.parse(raw)
      } catch (error) {
        const feature = error instanceof UpstreamError ? this.rejectedFeature(error, body) : null
        if (!feature) throw error
        this.unsupported.add(feature)
      }
    }
  }

  private buildBody(params: ChatParams): Record<string, unknown> {
    const body: Record<string, unknown> = {
      model: this.model,
      messages: params.messages.map(toWire),
    }
    if (params.temperature !== undefined && !this.unsupported.has('temperature')) {
      body.temperature = params.temperature
    }
    if (params.maxTokens !== undefined) {
      body[this.unsupported.has('max_tokens') ? 'max_completion_tokens' : 'max_tokens'] = params.maxTokens
    }
    if (params.tools?.length) {
      body.tools = params.tools.map((tool) => ({ type: 'function', function: tool }))
      if (params.toolChoice === 'required' && !this.unsupported.has('tool_choice')) {
        body.tool_choice = 'required'
      }
    }
    if (params.responseSchema) {
      if (!this.unsupported.has('json_schema')) {
        const { name, schema } = params.responseSchema
        body.response_format = { type: 'json_schema', json_schema: { name, schema, strict: true } }
      } else if (!this.unsupported.has('json_object')) {
        body.response_format = { type: 'json_object' }
      }
    }
    return body
  }

  /** Maps a 4xx to the optional feature it complains about, if we actually sent that feature. */
  private rejectedFeature(error: UpstreamError, body: Record<string, unknown>): Feature | null {
    if (error.upstreamStatus !== 400 && error.upstreamStatus !== 422) return null
    const text = error.body.toLowerCase()
    if ('max_tokens' in body && text.includes('max_tokens')) return 'max_tokens'
    if ('temperature' in body && text.includes('temperature')) return 'temperature'
    if ('tool_choice' in body && text.includes('tool_choice')) return 'tool_choice'
    if ('response_format' in body && /response_format|json_schema|json_object|schema/.test(text)) {
      return this.unsupported.has('json_schema') ? 'json_object' : 'json_schema'
    }
    return null
  }

  private parse(raw: unknown): ChatResult {
    const parsed = CompletionSchema.safeParse(raw)
    if (!parsed.success) {
      throw new AppError(502, 'llm_bad_response', `${this.name} returned an unexpected response shape.`)
    }
    const message = parsed.data.choices[0]!.message
    const promptTokens = parsed.data.usage?.prompt_tokens ?? 0
    const completionTokens = parsed.data.usage?.completion_tokens ?? 0
    return {
      content: message.content ?? '',
      toolCalls: (message.tool_calls ?? []).map((call) => ({
        id: call.id,
        name: call.function.name,
        arguments: parseArguments(call.function.arguments),
      })),
      usage: { promptTokens, completionTokens, totalTokens: promptTokens + completionTokens },
    }
  }
}

const EMBED_BATCH = 64

export class OpenAiEmbedder implements Embedder {
  readonly id: string
  readonly semantic = true

  constructor(private readonly options: OpenAiOptions) {
    this.id = `openai:${options.model}`
  }

  async embed(texts: string[]): Promise<number[][]> {
    const vectors: number[][] = []
    for (let i = 0; i < texts.length; i += EMBED_BATCH) {
      const input = texts.slice(i, i + EMBED_BATCH)
      const raw = await postJson(
        `${this.options.baseUrl}/embeddings`,
        { model: this.options.model, input },
        {
          provider: 'Embeddings API',
          headers: { authorization: `Bearer ${this.options.apiKey}` },
          timeoutMs: this.options.timeoutMs,
        },
      )
      const parsed = EmbeddingSchema.safeParse(raw)
      if (!parsed.success || parsed.data.data.length !== input.length) {
        throw new AppError(502, 'embedding_bad_response', 'The embeddings API returned an unexpected response.')
      }
      vectors.push(...parsed.data.data.sort((a, b) => a.index - b.index).map((item) => item.embedding))
    }
    return vectors
  }
}
