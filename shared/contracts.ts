/**
 * Wire contracts shared by the browser and the server. Zod schemas validate at
 * the server boundary; the inferred types are what the UI compiles against.
 */
import { z } from 'zod'

// ── Documents ────────────────────────────────────────────────────────────────

export interface DocumentSummary {
  docId: string
  filename: string
  mimeType: string
  chars: number
  chunkCount: number
  pageCount?: number
  sections: string[]
  embeddingModel: string
  createdAt: string
}

export interface ChunkSummary {
  chunkId: string
  chunkIndex: number
  section: string
  page?: number
  charRange: [number, number]
}

export interface DocumentDetail extends DocumentSummary {
  text: string
  chunks: ChunkSummary[]
}

export interface IngestResponse {
  documents: DocumentSummary[]
  /** Per-file failures; a bad file never sinks the rest of the batch. */
  failed: { filename: string; error: string }[]
}

// ── Chat ─────────────────────────────────────────────────────────────────────

export const ChatMessageSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string().max(20_000),
})
export type ChatMessage = z.infer<typeof ChatMessageSchema>

export const ChatRequestSchema = z.object({
  question: z.string().trim().min(1, 'question is required').max(2_000),
  history: z.array(ChatMessageSchema).max(100).default([]),
  /** Restricts every retrieval tool to one document, regardless of what the model asks for. */
  docId: z.string().max(64).optional(),
})
export type ChatRequest = z.input<typeof ChatRequestSchema>

export interface RetrievalScores {
  /** Fused Reciprocal Rank Fusion score; the only score used for ordering. */
  rrf: number
  dense: number | null
  denseRank: number | null
  bm25: number | null
  bm25Rank: number | null
}

export interface Citation {
  id: string
  chunkId: string
  docId: string
  filename: string
  section: string
  page?: number
  charRange: [number, number]
  quote: string
  /** Result of the deterministic check of `quote` against the source chunk. */
  quoteVerified: boolean
}

// ── Execution trace ──────────────────────────────────────────────────────────

export interface TokenUsage {
  promptTokens: number
  completionTokens: number
  totalTokens: number
}

export interface LlmCallTrace {
  purpose: 'query_rewrite' | 'tool_planning' | 'grounded_answer' | 'answer_repair'
  promptVersion: string
  durationMs: number
  usage: TokenUsage
}

export interface ToolCallTrace {
  step: number
  tool: string
  args: unknown
  /** `model` = chosen by the LLM. `orchestrator` = fallback search when the LLM searched for nothing. */
  initiator: 'model' | 'orchestrator'
  ok: boolean
  durationMs: number
  resultSummary: string
  error?: string
}

export interface RetrievedChunkTrace {
  citationId: string
  chunkId: string
  docId: string
  filename: string
  section: string
  page?: number
  chunkIndex: number
  charRange: [number, number]
  source: 'search' | 'neighbor'
  scores: RetrievalScores | null
  /** False when the chunk was retrieved but dropped by the token budget. */
  inContext: boolean
  cited: boolean
  preview: string
}

export interface CitationAudit {
  /** Distinct citation IDs in the text of the model's first draft, before any guardrail ran. */
  emitted: number
  /** Of those, how many exist in the context and carry a quote found in the source. */
  valid: number
  repaired: boolean
  /** The model gave an answer, but the server withheld it because no citation could be verified. */
  withheld: boolean
  /** The first draft had no inline markers at all, so `emitted` is 0 and says nothing about it. */
  uncited: boolean
  /** Problems found on the first attempt. */
  issues: string[]
}

export interface ExecutionTrace {
  requestId: string
  provider: string
  model: string
  embeddingModel: string
  originalQuery: string
  rewrittenQuery: string
  steps: number
  stopReason: 'model_finished' | 'max_steps' | 'no_tool_calls'
  toolCalls: ToolCallTrace[]
  chunks: RetrievedChunkTrace[]
  context: { budgetTokens: number; usedTokens: number; droppedChunks: number }
  citationAudit: CitationAudit
  llmCalls: LlmCallTrace[]
  usage: TokenUsage
  durationMs: number
}

export interface ChatResponse {
  answer: string
  citations: Citation[]
  confidence: number
  abstained: boolean
  reasoningSummary: string
  trace: ExecutionTrace
}

// ── Health & errors ──────────────────────────────────────────────────────────

export interface HealthResponse {
  llm: { configured: boolean; provider: string | null; model: string | null }
  embeddings: { model: string; semantic: boolean }
  storage: { kind: string; durable: boolean }
}

export interface ApiError {
  error: { code: string; message: string }
}
