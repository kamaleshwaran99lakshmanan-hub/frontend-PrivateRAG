import type { LlmMessage } from '../llm/types.js'

/**
 * A prompt is a versioned artifact with a typed input contract. The version is
 * recorded in every trace and eval run, so a metric change can be tied to a prompt
 * change. Bump it whenever wording changes.
 */
export interface PromptTemplate<Input> {
  readonly id: string
  readonly version: string
  build(input: Input): LlmMessage[]
}

export const promptRef = (prompt: PromptTemplate<never>) => `${prompt.id}@${prompt.version}`

/** Renders named sections in a fixed layout so every system prompt reads the same way. */
export function sections(parts: Record<string, string | string[]>): string {
  return Object.entries(parts)
    .map(([title, body]) => {
      const text = Array.isArray(body) ? body.map((line, i) => `${i + 1}. ${line}`).join('\n') : body
      return `## ${title.replace(/_/g, ' ')}\n${text}`
    })
    .join('\n\n')
}
