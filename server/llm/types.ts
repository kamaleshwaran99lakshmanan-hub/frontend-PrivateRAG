import type { TokenUsage } from '../../shared/contracts.js'

export type JsonSchema = Record<string, unknown>

export interface ToolCall {
  id: string
  name: string
  /** Raw, unvalidated arguments. Callers must parse these with the tool's Zod schema. */
  arguments: unknown
}

export type LlmMessage =
  | { role: 'system' | 'user'; content: string }
  | { role: 'assistant'; content: string; toolCalls?: ToolCall[] }
  | { role: 'tool'; toolCallId: string; toolName: string; content: string }

export interface ToolSpec {
  name: string
  description: string
  parameters: JsonSchema
}

export interface ChatParams {
  messages: LlmMessage[]
  tools?: ToolSpec[]
  /** `required` is a hint: providers without support fall back to `auto`. */
  toolChoice?: 'auto' | 'required'
  /**
   * `enforce: false` lets a provider whose schema enforcement has side effects use
   * plain JSON mode instead. Callers validate the reply either way.
   */
  responseSchema?: { name: string; schema: JsonSchema; enforce: boolean }
  temperature?: number
  maxTokens?: number
}

export interface ChatResult {
  content: string
  toolCalls: ToolCall[]
  usage: TokenUsage
}

export interface LlmProvider {
  readonly name: string
  readonly model: string
  chat(params: ChatParams): Promise<ChatResult>
}

export interface Embedder {
  /** Stored with every index: vectors from different models are not comparable. */
  readonly id: string
  readonly semantic: boolean
  embed(texts: string[], kind: 'document' | 'query'): Promise<number[][]>
}
