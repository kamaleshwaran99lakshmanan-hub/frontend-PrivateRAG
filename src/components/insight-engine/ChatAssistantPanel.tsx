import { Eraser } from 'lucide-react'
import type { SampleQuestion } from '../../lib/sample'
import type { Turn } from '../../lib/useChat'
import IconButton from '../ui/IconButton'
import ChatHistory from './ChatHistory'
import ChatInput from './ChatInput'
import type { ViewerTarget } from './types'

export type Scope = 'document' | 'all'

type ChatAssistantPanelProps = {
  turns: Turn[]
  pending: boolean
  scope: Scope
  suggestions: SampleQuestion[]
  onScopeChange: (scope: Scope) => void
  onAsk: (question: string) => void
  onClear: () => void
  onOpenSource: (target: ViewerTarget) => void
}

function ChatAssistantPanel({ turns, pending, scope, suggestions, onScopeChange, onAsk, onClear, onOpenSource }: ChatAssistantPanelProps) {
  return (
    <>
      <header className="flex items-center gap-2 border-b border-slate-200 px-4 py-2.5">
        <h1 className="mr-auto font-semibold text-slate-800">Document assistant</h1>
        <label className="flex items-center gap-1.5 text-sm text-slate-600">
          Search
          <select
            value={scope}
            onChange={(event) => onScopeChange(event.target.value as Scope)}
            className="rounded-md border border-slate-300 bg-white py-1 pl-2 pr-1 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600/40"
          >
            <option value="all">all documents</option>
            <option value="document">shown document</option>
          </select>
        </label>
        <IconButton label="Clear conversation" onClick={onClear} disabled={pending || turns.length === 0}>
          <Eraser className="h-4 w-4" aria-hidden />
        </IconButton>
      </header>
      <ChatHistory turns={turns} pending={pending} suggestions={suggestions} onAsk={onAsk} onOpenSource={onOpenSource} />
      <footer className="border-t border-slate-200 p-3">
        <ChatInput disabled={pending} onSend={onAsk} />
      </footer>
    </>
  )
}

export default ChatAssistantPanel
