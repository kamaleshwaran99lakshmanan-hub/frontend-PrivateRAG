import { useEffect, useRef, useState } from 'react'
import type { SampleQuestion } from '../../lib/sample'
import type { Turn } from '../../lib/useChat'
import Notice from '../ui/Notice'
import AssistantChatBubble from './AssistantChatBubble'
import type { ViewerTarget } from './types'
import UserChatBubble from './UserChatBubble'

type ChatHistoryProps = {
  turns: Turn[]
  pending: boolean
  suggestions: SampleQuestion[]
  onAsk: (question: string) => void
  onOpenSource: (target: ViewerTarget) => void
}

function Working() {
  const [elapsed, setElapsed] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => setElapsed((value) => value + 1), 1000)
    return () => clearInterval(timer)
  }, [])
  return (
    <p className="text-sm text-slate-500">
      <span role="status">Searching the documents and checking citations…</span> {elapsed > 2 && `${elapsed} s`}
    </p>
  )
}

function ChatHistory({ turns, pending, suggestions, onAsk, onOpenSource }: ChatHistoryProps) {
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (turns.length > 0) end.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }, [turns, pending])

  return (
    <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
      {turns.length === 0 && (
        <div className="space-y-3 py-4">
          <p className="text-sm text-slate-600">
            {suggestions.length > 0
              ? 'Ask a question, or start with one of these:'
              : 'Ask a question. Answers cite the passages they come from.'}
          </p>
          <ul className="space-y-2">
            {suggestions.map(({ question, shows }) => (
              <li key={question}>
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => onAsk(question)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-left text-sm text-slate-800 hover:border-[#385B7E] hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-blue-600/40"
                >
                  {question}
                  <span className="block text-xs text-slate-500">{shows}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {turns.map((turn) => {
        if (turn.role === 'user') return <UserChatBubble key={turn.id} content={turn.content} />
        if (turn.role === 'assistant') {
          return <AssistantChatBubble key={turn.id} response={turn.response} onOpenSource={onOpenSource} />
        }
        return (
          <Notice key={turn.id}>
            <p>{turn.content}</p>
            <button type="button" className="font-medium underline disabled:opacity-50" disabled={pending} onClick={() => onAsk(turn.question)}>
              Try again
            </button>
          </Notice>
        )
      })}
      {pending && <Working />}
      <div ref={end} />
    </div>
  )
}

export default ChatHistory
