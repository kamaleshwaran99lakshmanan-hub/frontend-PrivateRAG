import { useCallback, useRef, useState } from 'react'
import type { ChatMessage, ChatResponse } from '../../shared/contracts'
import { api, ApiRequestError, errorMessage } from './api'

export type Turn =
  | { id: number; role: 'user'; content: string }
  | { id: number; role: 'assistant'; response: ChatResponse }
  | { id: number; role: 'error'; content: string; question: string }

/** Prior turns as the server expects them. Failed exchanges are left out. */
function toHistory(turns: Turn[]): ChatMessage[] {
  return turns.flatMap((turn, index): ChatMessage[] => {
    if (turn.role === 'assistant') return [{ role: 'assistant', content: turn.response.answer }]
    if (turn.role === 'user' && turns[index + 1]?.role === 'assistant') return [{ role: 'user', content: turn.content }]
    return []
  })
}

/**
 * `restoreIndex` handles hosts that lost their in-memory index (a recycled serverless
 * instance). If it can rebuild the index, the question is retried once.
 */
export function useChat(restoreIndex: () => Promise<boolean>) {
  const [turns, setTurns] = useState<Turn[]>([])
  const [pending, setPending] = useState(false)
  const nextId = useRef(0)

  const ask = useCallback(
    async (question: string, docId?: string) => {
      const history = toHistory(turns).slice(-10)
      const send = () => api.chat({ question, history, docId })
      setTurns((current) => [...current, { id: nextId.current++, role: 'user', content: question }])
      setPending(true)
      try {
        const response = await send().catch(async (error: unknown) => {
          const lost =
            error instanceof ApiRequestError &&
            ['no_documents', 'document_not_found', 'stale_index'].includes(error.code)
          if (lost && (await restoreIndex())) return send()
          throw error
        })
        setTurns((current) => [...current, { id: nextId.current++, role: 'assistant', response }])
      } catch (error) {
        setTurns((current) => [...current, { id: nextId.current++, role: 'error', content: errorMessage(error), question }])
      } finally {
        setPending(false)
      }
    },
    [turns, restoreIndex],
  )

  return { turns, pending, ask, clear: useCallback(() => setTurns([]), []) }
}
