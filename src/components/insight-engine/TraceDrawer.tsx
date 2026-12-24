import { ChevronRight, CircleCheck, CircleX } from 'lucide-react'
import { useId, useState, type ReactNode } from 'react'
import type { ExecutionTrace } from '../../../shared/contracts'
import type { ViewerTarget } from './types'

const seconds = (ms: number) => (ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`)

const PURPOSES: Record<ExecutionTrace['llmCalls'][number]['purpose'], string> = {
  query_rewrite: 'Rewrite query',
  tool_planning: 'Choose tools',
  grounded_answer: 'Write answer',
  answer_repair: 'Repair citations',
}

const STOP_REASONS: Record<ExecutionTrace['stopReason'], string> = {
  model_finished: 'the model had enough evidence',
  max_steps: 'the step limit was reached',
  no_tool_calls: 'the model called no tools',
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h4 className="mb-1.5 text-xs font-semibold text-slate-700">{title}</h4>
      {children}
    </section>
  )
}

/** `0.812 (#1)`: raw score, then its rank within that retriever. */
const ranked = (score: number | null, rank: number | null, digits: number) =>
  score === null ? '–' : `${score.toFixed(digits)}${rank ? ` (#${rank})` : ''}`

type TraceDrawerProps = {
  trace: ExecutionTrace
  reasoningSummary: string
  onOpenSource: (target: ViewerTarget) => void
}

function TraceDrawer({ trace, reasoningSummary, onOpenSource }: TraceDrawerProps) {
  const [open, setOpen] = useState(false)
  const panelId = useId()
  const { citationAudit: audit, context, usage } = trace

  return (
    <div className="rounded-lg border border-slate-200 text-xs text-slate-600">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen(!open)}
        className="flex w-full items-center gap-1.5 rounded-lg px-3 py-2 text-left hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-blue-600/40"
      >
        <ChevronRight className={`h-4 w-4 shrink-0 transition-transform ${open ? 'rotate-90' : ''}`} aria-hidden />
        <span className="font-medium text-slate-800">Inspect AI trace</span>
        <span className="ml-auto text-slate-500">
          {trace.toolCalls.length} tool {trace.toolCalls.length === 1 ? 'call' : 'calls'} · {usage.totalTokens.toLocaleString()} tokens ·{' '}
          {seconds(trace.durationMs)}
        </span>
      </button>

      {open && (
        <div id={panelId} className="space-y-4 border-t border-slate-200 px-3 py-3">
          <Section title="Search query">
            <p>
              {trace.rewrittenQuery}
              {trace.rewrittenQuery !== trace.originalQuery && (
                <span className="block text-slate-500">Rewritten from “{trace.originalQuery}”</span>
              )}
            </p>
          </Section>

          <Section title="Tool calls">
            <ol className="space-y-1.5">
              {trace.toolCalls.map((call, index) => (
                <li key={index} className="rounded-md bg-slate-50 px-2.5 py-2">
                  <div className="flex items-start gap-1.5">
                    {call.ok ? (
                      <CircleCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-700" aria-label="Succeeded" />
                    ) : (
                      <CircleX className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-700" aria-label="Failed" />
                    )}
                    <code className="min-w-0 break-words text-slate-800">
                      {call.tool}({JSON.stringify(call.args)})
                    </code>
                    <span className="ml-auto shrink-0 text-slate-500">{seconds(call.durationMs)}</span>
                  </div>
                  <p className="ml-5 mt-0.5 break-words">
                    {call.resultSummary}
                    {call.initiator === 'orchestrator' && ' (run automatically because the model did not search)'}
                  </p>
                </li>
              ))}
            </ol>
            <p className="mt-1.5 text-slate-500">
              {trace.steps} tool {trace.steps === 1 ? 'round' : 'rounds'}. Stopped because {STOP_REASONS[trace.stopReason]}.
            </p>
          </Section>

          <Section title="Retrieved passages">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[30rem] text-left tabular-nums">
                <thead className="text-slate-500">
                  <tr>
                    <th className="py-1 pr-2 font-medium">Source</th>
                    <th className="py-1 pr-2 font-medium">Passage</th>
                    <th className="py-1 pr-2 font-medium" title="Reciprocal Rank Fusion score, which sets the order">RRF</th>
                    <th className="py-1 pr-2 font-medium" title="Cosine similarity and its rank">Vector</th>
                    <th className="py-1 font-medium" title="Keyword score and its rank">BM25</th>
                  </tr>
                </thead>
                <tbody>
                  {trace.chunks.map((chunk) => (
                    <tr key={chunk.chunkId} className={`border-t border-slate-100 align-top ${chunk.inContext ? '' : 'text-slate-400'}`}>
                      <td className="py-1.5 pr-2">
                        <button
                          type="button"
                          onClick={() => onOpenSource(chunk)}
                          className={`rounded px-1.5 py-0.5 font-semibold ring-1 ring-inset focus:outline-none focus:ring-2 focus:ring-blue-600/50 ${
                            chunk.cited ? 'bg-emerald-50 text-emerald-800 ring-emerald-600/30' : 'bg-white text-slate-600 ring-slate-300'
                          }`}
                        >
                          {chunk.citationId}
                        </button>
                      </td>
                      <td className="py-1.5 pr-2" title={chunk.preview}>
                        <span className="block text-slate-700">{chunk.section.split(' > ').pop() || chunk.filename}</span>
                        <span className="block text-slate-500">
                          {chunk.filename}
                          {chunk.source === 'neighbor' && ' · neighbor'}
                          {!chunk.inContext && ' · over token budget'}
                        </span>
                      </td>
                      <td className="py-1.5 pr-2">{chunk.scores?.rrf.toFixed(4) ?? '–'}</td>
                      <td className="whitespace-nowrap py-1.5 pr-2">{ranked(chunk.scores?.dense ?? null, chunk.scores?.denseRank ?? null, 3)}</td>
                      <td className="whitespace-nowrap py-1.5">{ranked(chunk.scores?.bm25 ?? null, chunk.scores?.bm25Rank ?? null, 2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-1.5 text-slate-500">
              Context: {context.usedTokens.toLocaleString()} of {context.budgetTokens.toLocaleString()} tokens (estimated).
            </p>
          </Section>

          <Section title="Citation check">
            <p>
              {audit.emitted === 0
                ? 'The first draft cited nothing.'
                : `${audit.valid} of ${audit.emitted} citations in the first draft were valid.`}
              {audit.repaired && ' The model then corrected them.'}
              {audit.withheld && ' The answer was withheld because no citation could be verified.'}
            </p>
            {audit.issues.length > 0 && (
              <ul className="mt-1 list-disc pl-4">
                {audit.issues.map((issue) => (
                  <li key={issue}>{issue}</li>
                ))}
              </ul>
            )}
            <p className="mt-1 text-slate-500">Model’s summary: {reasoningSummary}</p>
          </Section>

          <Section title="Model calls">
            <ul className="space-y-1">
              {trace.llmCalls.map((call, index) => (
                <li key={index} className="flex flex-wrap justify-between gap-x-3">
                  <span>
                    {PURPOSES[call.purpose]} <code className="text-slate-500">{call.promptVersion}</code>
                  </span>
                  <span className="tabular-nums">
                    {call.usage.promptTokens.toLocaleString()} in, {call.usage.completionTokens.toLocaleString()} out · {seconds(call.durationMs)}
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-1.5 text-slate-500">
              {trace.model} via {trace.provider}. Embeddings: {trace.embeddingModel}.
            </p>
          </Section>
        </div>
      )}
    </div>
  )
}

export default TraceDrawer
