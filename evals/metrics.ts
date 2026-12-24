import { normalizeQuote } from '../server/rag/quotes.js'
import type { RetrievalMode } from '../server/rag/retriever.js'
import type { Chunk } from '../server/rag/types.js'
import type { EvalCase } from './dataset.js'

/** Share of labelled spans fully contained in at least one of the given chunks. */
export function evidenceRecall(evidence: EvalCase['evidence'], chunks: Pick<Chunk, 'filename' | 'text'>[]): number {
  const found = evidence.filter(({ file, span }) =>
    chunks.some((chunk) => chunk.filename === file && normalizeQuote(chunk.text).includes(normalizeQuote(span))),
  )
  return found.length / evidence.length
}

/** Mean over labelled spans of 1/rank of the first chunk containing the span (0 if absent). */
export function reciprocalRank(evidence: EvalCase['evidence'], ranked: Pick<Chunk, 'filename' | 'text'>[]): number {
  const scores = evidence.map((item) => {
    const index = ranked.findIndex((chunk) => evidenceRecall([item], [chunk]) === 1)
    return index === -1 ? 0 : 1 / (index + 1)
  })
  return mean(scores) ?? 0
}

/** Mean, or null when nothing was measured, so "no data" can never be read as zero or as perfect. */
export function mean(values: number[]): number | null {
  return values.length === 0 ? null : values.reduce((sum, value) => sum + value, 0) / values.length
}

export function percentile(values: number[], p: number): number | null {
  if (values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)]!
}

export interface CaseResult {
  id: string
  type: EvalCase['type']
  question: string
  reference: string
  /** Null for unanswerable cases, which have no evidence to find. */
  retrieval: Record<RetrievalMode, { recallAt5: number; mrrAt10: number }> | null
  /** Set when the pipeline threw. The case then counts as a failure in every metric it belongs to. */
  error?: string
  answer?: string
  abstained?: boolean
  confidence?: number
  /** Recall of labelled evidence in the context the model actually saw. */
  contextRecall?: number | null
  citationAudit?: { emitted: number; valid: number; repaired: boolean; withheld: boolean; uncited: boolean; issues: string[] }
  finalCitations?: { total: number; verified: number }
  toolCalls?: { tool: string; initiator: string; ok: boolean }[]
  judgement?: { faithfulness: number; correctness: number; rationale: string } | { error: string }
  latencyMs?: number
  tokens?: { prompt: number; completion: number; total: number }
}

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0)

export function summarize(results: CaseResult[]) {
  // Retrieval-only runs never execute the pipeline, so its metrics must come out as null, not 0.
  const attempted = results.filter((r) => r.latencyMs !== undefined || r.error !== undefined)
  const answerable = attempted.filter((r) => r.type !== 'unanswerable')
  const traps = attempted.filter((r) => r.type === 'unanswerable')
  const ran = attempted.filter((r) => r.error === undefined)
  const ratio = (part: number, whole: number) => (whole === 0 ? null : part / whole)
  const graded = (r: CaseResult) => (r.judgement && 'faithfulness' in r.judgement ? r.judgement : null)

  const retrieval = (mode: RetrievalMode) => ({
    recallAt5: mean(results.flatMap((r) => r.retrieval?.[mode].recallAt5 ?? [])),
    mrrAt10: mean(results.flatMap((r) => r.retrieval?.[mode].mrrAt10 ?? [])),
  })

  return {
    cases: results.length,
    errors: attempted.length - ran.length,
    retrieval: { hybrid: retrieval('hybrid'), dense: retrieval('dense'), bm25: retrieval('bm25') },
    contextRecall: mean(answerable.map((r) => r.contextRecall ?? 0)),
    // Measured on the first draft. After the guardrail this would be close to 100% by construction.
    citationValidityFirstDraft: ratio(
      sum(ran.map((r) => r.citationAudit!.valid)),
      sum(ran.map((r) => r.citationAudit!.emitted)),
    ),
    // Drafts with no markers don't count towards validity, so report them or the ratio flatters the model.
    firstDraftsWithoutCitations: ran.filter((r) => r.citationAudit!.uncited).length,
    citationValidityFinal: ratio(
      sum(ran.map((r) => r.finalCitations!.verified)),
      sum(ran.map((r) => r.finalCitations!.total)),
    ),
    abstentionAccuracy: ratio(traps.filter((r) => r.abstained === true).length, traps.length),
    // Refusals the model did not choose itself: its answer was withheld for lack of a verifiable citation.
    abstentionsForcedByGuardrail: ran.filter((r) => r.citationAudit!.withheld).length,
    falseAbstentionRate: ratio(answerable.filter((r) => r.abstained === true).length, answerable.length),
    faithfulness: mean(ran.flatMap((r) => graded(r)?.faithfulness ?? [])),
    // Refusing or crashing on an answerable question scores 0. A judge failure is excluded and counted below.
    answerCorrectness: mean(
      answerable.flatMap((r) => (r.error !== undefined || r.abstained ? 0 : (graded(r)?.correctness ?? []))),
    ),
    judgeFailures: ran.filter((r) => r.judgement && 'error' in r.judgement).length,
    modelInitiatedSearchRate: ratio(
      ran.filter((r) => r.toolCalls!.some((c) => c.tool === 'search_documents' && c.initiator === 'model' && c.ok)).length,
      ran.length,
    ),
    latencyMs: { mean: mean(ran.map((r) => r.latencyMs!)), p95: percentile(ran.map((r) => r.latencyMs!), 0.95) },
    tokensPerQuestion: {
      prompt: mean(ran.map((r) => r.tokens!.prompt)),
      completion: mean(ran.map((r) => r.tokens!.completion)),
      total: mean(ran.map((r) => r.tokens!.total)),
    },
  }
}
export type Summary = ReturnType<typeof summarize>
