import type { Summary } from './metrics.js'

export interface RunConfig {
  startedAt: string
  gitCommit: string | null
  llm: string | null
  judge: string | null
  embeddings: string
  prompts: Record<string, string>
  chunking: { chunkSizeTokens: number; overlapTokens: number }
  contextBudgetTokens: number
  maxSteps: number
  corpus: { documents: number; chunks: number }
}

const percent = (value: number | null) => (value === null ? 'n/a' : `${(value * 100).toFixed(1)}%`)
const score = (value: number | null) => (value === null ? 'n/a' : value.toFixed(2))
const whole = (value: number | null) => (value === null ? 'n/a' : Math.round(value).toLocaleString('en-US'))
const seconds = (value: number | null) => (value === null ? 'n/a' : `${(value / 1000).toFixed(1)} s`)

export function renderReport(config: RunConfig, summary: Summary, retrievalOnly: boolean): string {
  const { hybrid, dense, bm25 } = summary.retrieval
  const pair = (result: typeof hybrid) => `${percent(result.recallAt5)} / ${score(result.mrrAt10)}`
  const rows: [string, string, string][] = [
    ['Retrieval Recall@5 / MRR@10, hybrid RRF', pair(hybrid), 'deterministic'],
    ['— dense only', pair(dense), 'deterministic'],
    ['— BM25 only', pair(bm25), 'deterministic'],
  ]
  if (!retrievalOnly) {
    rows.push(
      ['Evidence recall in final context', percent(summary.contextRecall), 'deterministic'],
      ['Citation validity, first draft', percent(summary.citationValidityFirstDraft), 'deterministic'],
      ['First drafts missing inline citations', `${summary.firstDraftsWithoutCitations} of ${summary.cases}`, 'deterministic, not part of the ratio above'],
      ['Citation validity, after guardrail', percent(summary.citationValidityFinal), 'deterministic'],
      ['Abstention accuracy (unanswerable)', percent(summary.abstentionAccuracy), 'deterministic'],
      ['False abstentions (answerable)', percent(summary.falseAbstentionRate), 'deterministic, lower is better'],
      ['Refusals forced by the citation guardrail', `${summary.abstentionsForcedByGuardrail} of ${summary.cases}`, 'the model answered, the server withheld it'],
      ['Faithfulness', score(summary.faithfulness), 'LLM judge, 0–1'],
      ['Answer correctness', score(summary.answerCorrectness), 'LLM judge, 0–1'],
      ['Questions where the model chose to search', percent(summary.modelInitiatedSearchRate), 'deterministic'],
      ['Latency, mean / p95', `${seconds(summary.latencyMs.mean)} / ${seconds(summary.latencyMs.p95)}`, 'wall clock'],
      ['Tokens per question', whole(summary.tokensPerQuestion.total), 'reported by the provider'],
      ['Pipeline errors / judge failures', `${summary.errors} / ${summary.judgeFailures}`, `of ${summary.cases} cases`],
    )
  }
  return [
    `Model: \`${config.llm ?? 'none (retrieval only)'}\` · Judge: \`${config.judge ?? 'none'}\` · Embeddings: \`${config.embeddings}\``,
    `Cases: ${summary.cases} · Corpus: ${config.corpus.documents} documents, ${config.corpus.chunks} chunks · Run: ${config.startedAt.slice(0, 10)}${config.gitCommit ? ` · Commit: \`${config.gitCommit}\`` : ''}`,
    '',
    '| Metric | Result | How it is measured |',
    '|---|---|---|',
    ...rows.map((row) => `| ${row.join(' | ')} |`),
  ].join('\n')
}
