import type { ChatResponse } from '../../../shared/contracts'
import StatusPill from '../ui/StatusPill'
import CitationPill from './CitationPill'
import TraceDrawer from './TraceDrawer'
import type { ViewerTarget } from './types'

type AssistantChatBubbleProps = {
  response: ChatResponse
  onOpenSource: (target: ViewerTarget) => void
}

function AssistantChatBubble({ response, onOpenSource }: AssistantChatBubbleProps) {
  const { answer, citations, abstained, confidence, reasoningSummary, trace } = response
  const byId = new Map(citations.map((citation) => [citation.id, citation]))
  const unverified = citations.some((citation) => !citation.quoteVerified)

  return (
    <article className="max-w-full space-y-2">
      <div className="rounded-2xl rounded-bl-sm border border-slate-200 bg-slate-50 px-4 py-3">
        <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-800">
          {answer.split(/(\[C\d+\])/).map((part, index) => {
            const citation = byId.get(part.slice(1, -1))
            return citation ? <CitationPill key={index} citation={citation} onOpen={() => onOpenSource(citation)} /> : part
          })}
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {abstained ? (
            <StatusPill tone="warning">Not found in the documents</StatusPill>
          ) : (
            <>
              <StatusPill tone={unverified ? 'warning' : 'success'}>
                {unverified ? 'Some quotes not verified' : 'Quotes verified'}
              </StatusPill>
              <span className="text-xs text-slate-500">Model confidence {Math.round(confidence * 100)}%</span>
            </>
          )}
        </div>
      </div>
      <TraceDrawer trace={trace} reasoningSummary={reasoningSummary} onOpenSource={onOpenSource} />
    </article>
  )
}

export default AssistantChatBubble
