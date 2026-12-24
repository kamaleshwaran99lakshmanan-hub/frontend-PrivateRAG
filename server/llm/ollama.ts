/**
 * Ollama via its native API rather than its OpenAI shim: only the native endpoint
 * accepts `num_ctx`. Without it Ollama silently truncates long prompts, which in a
 * RAG system means losing evidence with no error.
 */
import { z } from 'zod'
import { AppError } from '../errors.js'
import { postJson, UpstreamError } from './http.js'
import type { ChatParams, ChatResult, Embedder, LlmMessage, LlmProvider } from './types.js'

const ChatSchema = z.object({
  message: z.object({
    content: z.string().default(''),
    tool_calls: z
      .array(z.object({ function: z.object({ name: z.string(), arguments: z.unknown() }) }))
      .nullish(),
  }),
  prompt_eval_count: z.number().default(0),
  eval_count: z.number().default(0),
})

const EmbedSchema = z.object({ embeddings: z.array(z.array(z.number())) })

function toWire(message: LlmMessage) {
  if (message.role === 'tool') {
    return { role: 'tool', tool_name: message.toolName, content: message.content }
  }
  if (message.role === 'assistant' && message.toolCalls?.length) {
    return {
      role: 'assistant',
      content: message.content,
      tool_calls: message.toolCalls.map((call) => ({
        // Ollama requires an object here, and a model can emit something that isn't one.
        function: { name: call.name, arguments: isRecord(call.arguments) ? call.arguments : {} },
      })),
    }
  }
  return { role: message.role, content: message.content }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export class OllamaProvider implements LlmProvider {
  readonly name = 'ollama'
  readonly model: string
  private callCounter = 0
  /** Disables hidden reasoning on hybrid models; dropped for models that reject the flag. */
  private sendThink = true

  constructor(
    private readonly options: { baseUrl: string; model: string; numCtx: number; timeoutMs: number },
  ) {
    this.model = options.model
  }

  async chat(params: ChatParams): Promise<ChatResult> {
    const body = {
      model: this.model,
      stream: false,
      messages: params.messages.map(toWire),
      ...(params.tools?.length && {
        tools: params.tools.map((tool) => ({ type: 'function', function: tool })),
      }),
      // Ollama's schema grammar emits keys alphabetically, which would put the answer
      // before the evidence. Plain JSON mode keeps the order the prompt asks for, so the
      // grammar is reserved for retries after a reply fails validation.
      ...(params.responseSchema && {
        format: params.responseSchema.enforce ? params.responseSchema.schema : 'json',
      }),
      options: {
        num_ctx: this.options.numCtx,
        ...(params.temperature !== undefined && { temperature: params.temperature }),
        ...(params.maxTokens !== undefined && { num_predict: params.maxTokens }),
      },
    }
    const parsed = ChatSchema.safeParse(await this.post(body))
    if (!parsed.success) {
      throw new AppError(502, 'llm_bad_response', 'Ollama returned an unexpected response shape.')
    }
    const { message, prompt_eval_count: promptTokens, eval_count: completionTokens } = parsed.data
    return {
      content: message.content.replace(/<think>[\s\S]*?<\/think>/g, '').trim(),
      toolCalls: (message.tool_calls ?? []).map((call) => ({
        id: `call_${++this.callCounter}`,
        name: call.function.name,
        arguments: call.function.arguments ?? {},
      })),
      usage: { promptTokens, completionTokens, totalTokens: promptTokens + completionTokens },
    }
  }

  private async post(body: Record<string, unknown>): Promise<unknown> {
    const send = (payload: Record<string, unknown>) =>
      postJson(`${this.options.baseUrl}/api/chat`, payload, {
        provider: 'Ollama',
        timeoutMs: this.options.timeoutMs,
      })
    if (!this.sendThink) return send(body)
    try {
      return await send({ ...body, think: false })
    } catch (error) {
      if (error instanceof UpstreamError && error.upstreamStatus === 400 && /think/i.test(error.body)) {
        this.sendThink = false
        return send(body)
      }
      throw error
    }
  }
}

export class OllamaEmbedder implements Embedder {
  readonly id: string
  readonly semantic = true

  constructor(private readonly options: { baseUrl: string; model: string; timeoutMs: number }) {
    this.id = `ollama:${options.model}`
  }

  async embed(texts: string[], kind: 'document' | 'query'): Promise<number[][]> {
    // nomic-embed-text is trained with task prefixes and retrieves noticeably worse without them.
    const prefix = this.options.model.includes('nomic-embed-text') ? `search_${kind}: ` : ''
    const raw = await postJson(
      `${this.options.baseUrl}/api/embed`,
      { model: this.options.model, input: texts.map((text) => prefix + text) },
      { provider: 'Ollama', timeoutMs: this.options.timeoutMs },
    )
    const parsed = EmbedSchema.safeParse(raw)
    if (!parsed.success || parsed.data.embeddings.length !== texts.length) {
      throw new AppError(502, 'embedding_bad_response', 'Ollama returned an unexpected embedding response.')
    }
    return parsed.data.embeddings
  }
}
