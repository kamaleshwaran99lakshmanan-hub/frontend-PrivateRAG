import { useCallback, useState } from 'react'
import { Navigate, useNavigate, useParams } from 'react-router-dom'
import ChatAssistantPanel, { type Scope } from '../components/insight-engine/ChatAssistantPanel'
import DocumentViewerPanel from '../components/insight-engine/DocumentViewerPanel'
import SplitScreenLayout from '../components/insight-engine/SplitScreenLayout'
import type { ViewerTarget } from '../components/insight-engine/types'
import { SAMPLE_FILENAMES, SAMPLE_QUESTIONS } from '../lib/sample'
import { useChat } from '../lib/useChat'
import { useDocuments } from '../lib/useDocuments'

/** `/chat` searches everything; `/document/:documentId` starts scoped to that document. */
function InsightEnginePage() {
  const { documentId } = useParams<{ documentId: string }>()
  const navigate = useNavigate()
  const { documents, loadSample } = useDocuments()
  const [scope, setScope] = useState<Scope>(documentId ? 'document' : 'all')
  const [selected, setSelected] = useState<string | null>(documentId ?? null)
  const [target, setTarget] = useState<ViewerTarget | null>(null)

  const onlySamples = !!documents?.length && documents.every((doc) => SAMPLE_FILENAMES.has(doc.filename))
  // Only the bundled samples can be rebuilt from here; the browser keeps no copy of uploads.
  const restoreIndex = useCallback(async () => onlySamples && (await loadSample()), [onlySamples, loadSample])
  const { turns, pending, ask, clear } = useChat(restoreIndex)

  if (documents === null) return <p className="py-24 text-center text-slate-500">Loading…</p>
  if (documents.length === 0) return <Navigate to="/dashboard" replace />

  const shownId = documents.some((doc) => doc.docId === selected) ? selected! : documents[0].docId
  const openSource = ({ docId, charRange }: ViewerTarget) => {
    setSelected(docId)
    // A new object each time, so clicking the same citation again scrolls back to it.
    setTarget({ docId, charRange })
  }

  return (
    <SplitScreenLayout
      document={
        <DocumentViewerPanel
          documents={documents}
          selectedId={shownId}
          target={target}
          onSelect={(docId) => {
            setSelected(docId)
            setTarget(null)
            if (documentId) navigate(`/document/${docId}`, { replace: true })
          }}
        />
      }
      chat={
        <ChatAssistantPanel
          turns={turns}
          pending={pending}
          scope={scope}
          suggestions={onlySamples && scope === 'all' ? SAMPLE_QUESTIONS : []}
          onScopeChange={setScope}
          onAsk={(question) => void ask(question, scope === 'document' ? shownId : undefined)}
          onClear={clear}
          onOpenSource={openSource}
        />
      }
    />
  )
}

export default InsightEnginePage
