import { LocalHashEmbedder } from '../server/llm/localEmbedder.js'
import type { ChatParams, ChatResult, LlmProvider } from '../server/llm/types.js'
import { ingestDocument } from '../server/rag/ingest.js'
import type { Chunk } from '../server/rag/types.js'

export const embedder = new LocalHashEmbedder()

export const ingestText = (filename: string, text: string) =>
  ingestDocument(
    { filename, bytes: new TextEncoder().encode(text) },
    { embedder, chunking: { chunkSizeTokens: 60, overlapTokens: 10 } },
  )

export const makeChunk = (overrides: Partial<Chunk> & { text: string }): Chunk => ({
  chunkId: `doc:${overrides.chunkIndex ?? 0}`,
  docId: 'doc',
  filename: 'doc.md',
  section: 'Section',
  chunkIndex: 0,
  charRange: [0, overrides.text.length],
  ...overrides,
})

type Reply = Partial<Pick<ChatResult, 'content' | 'toolCalls'>>

/** Plays back fixed replies in order, so tests cover orchestration without a network. */
export class ScriptedLlm implements LlmProvider {
  readonly name = 'scripted'
  readonly model = 'test'
  readonly requests: ChatParams[] = []

  constructor(private readonly replies: (Reply | ((params: ChatParams) => Reply))[]) {}

  async chat(params: ChatParams): Promise<ChatResult> {
    this.requests.push({ ...params, messages: [...params.messages] })
    const next = this.replies.shift()
    if (!next) throw new Error('ScriptedLlm ran out of replies')
    const reply = typeof next === 'function' ? next(params) : next
    return {
      content: reply.content ?? '',
      toolCalls: reply.toolCalls ?? [],
      usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
    }
  }
}
