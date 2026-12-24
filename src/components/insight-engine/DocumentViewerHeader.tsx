import { FileText } from 'lucide-react'
import type { DocumentSummary } from '../../../shared/contracts'

type DocumentViewerHeaderProps = {
  documents: DocumentSummary[]
  selectedId: string | null
  onSelect: (docId: string) => void
}

function DocumentViewerHeader({ documents, selectedId, onSelect }: DocumentViewerHeaderProps) {
  return (
    <header className="flex items-center gap-2 border-b border-slate-200 px-4 py-3">
      <FileText className="h-5 w-5 shrink-0 text-[#385B7E]" aria-hidden />
      <select
        aria-label="Document shown"
        value={selectedId ?? ''}
        onChange={(event) => onSelect(event.target.value)}
        className="min-w-0 flex-1 truncate rounded-md border-0 bg-transparent py-1 font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600/40"
      >
        {documents.map((document) => (
          <option key={document.docId} value={document.docId}>
            {document.filename}
          </option>
        ))}
      </select>
    </header>
  )
}

export default DocumentViewerHeader
