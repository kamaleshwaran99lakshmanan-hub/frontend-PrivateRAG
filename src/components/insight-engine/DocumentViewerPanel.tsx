import { useEffect, useState } from 'react'
import type { DocumentDetail, DocumentSummary } from '../../../shared/contracts'
import { api, errorMessage } from '../../lib/api'
import Notice from '../ui/Notice'
import DocumentViewerContent from './DocumentViewerContent'
import DocumentViewerHeader from './DocumentViewerHeader'
import type { ViewerTarget } from './types'

type DocumentViewerPanelProps = {
  documents: DocumentSummary[]
  selectedId: string | null
  target: ViewerTarget | null
  onSelect: (docId: string) => void
}

function DocumentViewerPanel({ documents, selectedId, target, onSelect }: DocumentViewerPanelProps) {
  const [detail, setDetail] = useState<DocumentDetail | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!selectedId) return
    let stale = false
    setError(null)
    api.document(selectedId).then(
      (loaded) => !stale && setDetail(loaded),
      (reason) => !stale && setError(errorMessage(reason)),
    )
    return () => {
      stale = true
    }
  }, [selectedId])

  return (
    <>
      <DocumentViewerHeader documents={documents} selectedId={selectedId} onSelect={onSelect} />
      {error ? (
        <div className="p-4">
          <Notice>{error}</Notice>
        </div>
      ) : detail && detail.docId === selectedId ? (
        <DocumentViewerContent document={detail} target={target} />
      ) : (
        <p className="p-5 text-sm text-slate-500">Loading…</p>
      )}
    </>
  )
}

export default DocumentViewerPanel
