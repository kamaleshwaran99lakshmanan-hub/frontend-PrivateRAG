/**
 * npm run eval                          full run (needs an LLM; see .env.example)
 * npm run eval -- --retrieval-only      deterministic retrieval metrics, no LLM needed
 * npm run eval -- --ids d01,u03         only these cases
 * npm run eval -- --out path.json       write somewhere other than evals/results.json
 */
import { execFileSync } from 'node:child_process'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { runAgent } from '../server/agent/agent.js'
import { loadConfig, type AppConfig } from '../server/config.js'
import { loadEnvFiles } from '../server/env.js'
import { createEmbedder, createLlm } from '../server/llm/provider.js'
import type { Embedder, LlmProvider } from '../server/llm/types.js'
import { PROMPT_VERSIONS } from '../server/prompts/index.js'
import { promptRef } from '../server/prompts/template.js'
import { ingestDocument } from '../server/rag/ingest.js'
import { retrieve, type RetrievalMode } from '../server/rag/retriever.js'
import type { StoredDocument } from '../server/rag/types.js'
import { loadCorpus, loadDataset, type EvalCase } from './dataset.js'
import { judge, judgePrompt } from './judge.js'
import { evidenceRecall, reciprocalRank, summarize, type CaseResult } from './metrics.js'
import { renderReport, type RunConfig } from './report.js'

const SETUP_HELP = `No LLM is configured, so answer quality cannot be measured.

  Cloud:   OPENAI_API_KEY=sk-... npm run eval
  Ollama:  ollama pull qwen3:4b && ollama pull nomic-embed-text
           OLLAMA_BASE_URL=http://localhost:11434 npm run eval

  Retrieval metrics only, no LLM needed:  npm run eval:retrieval`

/** JUDGE_MODEL grades with a different model on the same provider. */
function judgeFor(config: AppConfig): LlmProvider | null {
  if (!config.llm) return null
  const model = process.env.JUDGE_MODEL?.trim()
  return createLlm(model ? { ...config, llm: { ...config.llm, model } } : config)
}

function gitCommit(): string | null {
  try {
    const run = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8', stdio: 'pipe' }).trim()
    return run('rev-parse', '--short', 'HEAD') + (run('status', '--porcelain', '--', 'server', 'evals/corpus', 'evals/dataset.json') ? '-dirty' : '')
  } catch {
    return null
  }
}

async function measureRetrieval(testCase: EvalCase, documents: StoredDocument[], embedder: Embedder) {
  if (testCase.evidence.length === 0) return null
  const chunks = documents.flatMap((doc) => doc.chunks)
  const measure = async (mode: RetrievalMode) => {
    const ranked = (await retrieve(testCase.question, chunks, embedder, { topK: 10, mode })).map((r) => r.chunk)
    return {
      recallAt5: evidenceRecall(testCase.evidence, ranked.slice(0, 5)),
      mrrAt10: reciprocalRank(testCase.evidence, ranked),
    }
  }
  return { hybrid: await measure('hybrid'), dense: await measure('dense'), bm25: await measure('bm25') }
}

async function measureAnswer(
  testCase: EvalCase,
  documents: StoredDocument[],
  deps: { config: AppConfig; llm: LlmProvider; judgeLlm: LlmProvider; embedder: Embedder },
): Promise<Partial<CaseResult>> {
  const { config, llm, judgeLlm, embedder } = deps
  const response = await runAgent({
    llm, embedder, documents,
    question: testCase.question,
    maxSteps: config.maxSteps,
    contextBudgetTokens: config.contextBudgetTokens,
  })
  const { trace, context } = response
  const chunkText = new Map(documents.flatMap((doc) => doc.chunks).map((chunk) => [chunk.chunkId, chunk.text]))
  const inContext = trace.chunks
    .filter((chunk) => chunk.inContext)
    .map(({ filename, chunkId }) => ({ filename, text: chunkText.get(chunkId)! }))

  let judgement: CaseResult['judgement']
  if (!response.abstained) {
    try {
      judgement = await judge(judgeLlm, {
        question: testCase.question,
        reference: testCase.reference,
        answer: response.answer,
        context: context.text,
      })
    } catch (error) {
      judgement = { error: error instanceof Error ? error.message : String(error) }
    }
  }
  return {
    answer: response.answer,
    abstained: response.abstained,
    confidence: response.confidence,
    contextRecall: testCase.evidence.length ? evidenceRecall(testCase.evidence, inContext) : null,
    citationAudit: trace.citationAudit,
    finalCitations: {
      total: response.citations.length,
      verified: response.citations.filter((citation) => citation.quoteVerified).length,
    },
    toolCalls: trace.toolCalls.map(({ tool, initiator, ok }) => ({ tool, initiator, ok })),
    judgement,
    latencyMs: trace.durationMs,
    tokens: {
      prompt: trace.usage.promptTokens,
      completion: trace.usage.completionTokens,
      total: trace.usage.totalTokens,
    },
  }
}

async function main() {
  const { values: flags } = parseArgs({
    options: { 'retrieval-only': { type: 'boolean', default: false }, ids: { type: 'string' }, out: { type: 'string' } },
  })
  const retrievalOnly = flags['retrieval-only']
  loadEnvFiles()
  const config = loadConfig()
  if (!retrievalOnly && !config.llm) {
    console.error(SETUP_HELP)
    process.exitCode = 1
    return
  }

  const embedder = createEmbedder(config)
  const llm = retrievalOnly ? null : createLlm(config)
  const judgeLlm = retrievalOnly ? null : judgeFor(config)
  const corpus = await loadCorpus()
  const wanted = flags.ids?.split(',')
  const cases = (await loadDataset(corpus)).filter((c) => !wanted || wanted.includes(c.id))

  const documents: StoredDocument[] = []
  for (const file of corpus) documents.push(await ingestDocument(file, { embedder, chunking: config.chunking }))

  const runConfig: RunConfig = {
    startedAt: new Date().toISOString(),
    gitCommit: gitCommit(),
    llm: llm && `${llm.name} / ${llm.model}`,
    judge: judgeLlm && `${judgeLlm.name} / ${judgeLlm.model}`,
    embeddings: embedder.id,
    prompts: { ...PROMPT_VERSIONS, judge: promptRef(judgePrompt) },
    chunking: config.chunking,
    contextBudgetTokens: config.contextBudgetTokens,
    maxSteps: config.maxSteps,
    corpus: { documents: documents.length, chunks: documents.reduce((n, doc) => n + doc.chunks.length, 0) },
  }

  const results: CaseResult[] = []
  // Partial runs get their own file, so results.json only ever holds a full run.
  const fallback = retrievalOnly ? 'results.retrieval.json' : wanted ? 'results.partial.json' : 'results.json'
  const out = flags.out ?? join(import.meta.dirname, fallback)

  for (const testCase of cases) {
    const { id, type, question, reference } = testCase
    const result: CaseResult = {
      id, type, question, reference,
      retrieval: await measureRetrieval(testCase, documents, embedder),
    }
    if (llm && judgeLlm) {
      try {
        Object.assign(result, await measureAnswer(testCase, documents, { config, llm, judgeLlm, embedder }))
      } catch (error) {
        result.error = error instanceof Error ? error.message : String(error)
      }
      const outcome = result.error ? `ERROR ${result.error}` : result.abstained ? 'abstained' : 'answered'
      console.error(`[${results.length + 1}/${cases.length}] ${id} ${outcome} (${Math.round((result.latencyMs ?? 0) / 1000)}s)`)
    }
    results.push(result)
  }

  const summary = summarize(results)
  await writeFile(out, `${JSON.stringify({ config: runConfig, summary, results }, null, 2)}\n`)
  console.log(`\n${renderReport(runConfig, summary, retrievalOnly)}\n\nSaved to ${out}`)
}

await main()
