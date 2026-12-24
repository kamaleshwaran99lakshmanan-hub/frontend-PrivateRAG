import { z } from 'zod'
import type { TokenUsage } from '../../shared/contracts.js'
import { AppError } from '../errors.js'
import type { JsonSchema, LlmMessage, LlmProvider } from './types.js'

/** Keywords that strict-mode structured output implementations commonly reject. Zod still enforces them. */
const UNPORTABLE_KEYWORDS = new Set([
  '$schema', 'default', 'format', 'minLength', 'maxLength', 'minItems', 'maxItems',
  'minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum',
])

/** JSON Schema for the wire, derived from the same Zod schema that validates the reply. */
export function toJsonSchema(schema: z.ZodType, io: 'input' | 'output' = 'output'): JsonSchema {
  return strip(z.toJSONSchema(schema, { io })) as JsonSchema
}

function strip(node: unknown, isPropertyMap = false): unknown {
  if (Array.isArray(node)) return node.map((item) => strip(item))
  if (typeof node !== 'object' || node === null) return node
  return Object.fromEntries(
    Object.entries(node)
      // Inside `properties`, keys are field names, not schema keywords.
      .filter(([key]) => isPropertyMap || !UNPORTABLE_KEYWORDS.has(key))
      .map(([key, value]) => [key, strip(value, key === 'properties' && !isPropertyMap)]),
  )
}

export function addUsage(a: TokenUsage, b: TokenUsage): TokenUsage {
  return {
    promptTokens: a.promptTokens + b.promptTokens,
    completionTokens: a.completionTokens + b.completionTokens,
    totalTokens: a.totalTokens + b.totalTokens,
  }
}
export const ZERO_USAGE: TokenUsage = { promptTokens: 0, completionTokens: 0, totalTokens: 0 }

/** Parses JSON from a reply, tolerating the code fences some models add in plain JSON mode. */
export function parseJsonReply(content: string): unknown {
  const unfenced = content.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')
  return JSON.parse(unfenced)
}

/**
 * Requests JSON matching `schema`, validates it, and gives the model one chance to
 * fix a reply that doesn't validate by showing it the exact errors.
 */
export async function generateStructured<T>(
  llm: LlmProvider,
  options: {
    name: string
    schema: z.ZodType<T>
    messages: LlmMessage[]
    temperature?: number
    maxTokens?: number
  },
): Promise<{ value: T; usage: TokenUsage }> {
  const messages = [...options.messages]
  let usage = ZERO_USAGE
  for (let attempt = 0; attempt < 2; attempt++) {
    const reply = await llm.chat({
      messages,
      responseSchema: { name: options.name, schema: toJsonSchema(options.schema), enforce: attempt > 0 },
      temperature: options.temperature ?? 0,
      maxTokens: options.maxTokens,
    })
    usage = addUsage(usage, reply.usage)

    let problem: string
    try {
      const parsed = options.schema.safeParse(parseJsonReply(reply.content))
      if (parsed.success) return { value: parsed.data, usage }
      problem = z.prettifyError(parsed.error)
    } catch {
      problem = 'The reply was not valid JSON.'
    }
    messages.push(
      { role: 'assistant', content: reply.content },
      {
        role: 'user',
        content: `Your reply failed validation:\n${problem}\nReply again with only the corrected JSON object.`,
      },
    )
  }
  throw new AppError(502, 'llm_invalid_output', 'The model did not return a valid structured answer.')
}
