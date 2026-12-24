import { z } from 'zod'
import type { ChatMessage } from '../../shared/contracts.js'
import { estimateTokens } from '../rag/tokenize.js'
import { sections, type PromptTemplate } from './template.js'

export const QueryRewriteSchema = z.object({
  standaloneQuery: z.string().trim().min(1).max(500).describe('The follow-up rewritten to make sense on its own'),
})

const MAX_TURNS = 6
const MAX_HISTORY_TOKENS = 1_000
const MAX_TURN_CHARS = 1_200

/** Most recent turns that fit both limits, oldest first. Long turns are clipped, not dropped. */
export function boundHistory(history: ChatMessage[]): ChatMessage[] {
  const kept: ChatMessage[] = []
  let used = 0
  for (const turn of history.slice(-MAX_TURNS).reverse()) {
    const content = turn.content.length > MAX_TURN_CHARS ? `${turn.content.slice(0, MAX_TURN_CHARS)}…` : turn.content
    used += estimateTokens(content)
    if (used > MAX_HISTORY_TOKENS) break
    kept.unshift({ role: turn.role, content })
  }
  return kept
}

const SYSTEM = sections({
  Role: 'You rewrite the latest message of a conversation into one standalone search query over a document library.',
  Rules: [
    'Replace pronouns and references ("it", "that plan", "the second one") with the names they refer to in the conversation.',
    'Keep identifiers, numbers, units and quoted terms exactly as written.',
    'If the message already stands on its own, return it unchanged.',
    'Never answer the question, and never add facts or constraints the user did not state.',
  ],
  Example: [
    'Conversation: user asked "What is the warranty on the X200 pump?", assistant answered "24 months [C1]."',
    'Latest message: "and for the smaller one?"',
    'Output: {"standaloneQuery":"What is the warranty on the pump model smaller than the X200?"}',
  ].join('\n'),
  Output: 'Return only a JSON object: {"standaloneQuery": string}',
})

export const queryRewritePrompt: PromptTemplate<{ question: string; history: ChatMessage[] }> = {
  id: 'query-rewrite',
  version: '1.0.0',
  build: ({ question, history }) => [
    { role: 'system', content: SYSTEM },
    {
      role: 'user',
      content: `Conversation:\n${boundHistory(history)
        .map((turn) => `${turn.role}: ${turn.content}`)
        .join('\n')}\n\nLatest message: ${question}`,
    },
  ],
}
