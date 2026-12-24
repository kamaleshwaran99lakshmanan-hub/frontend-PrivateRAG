import type { DocumentSummary } from '../../../shared/contracts'
import DocumentListItem from './DocumentListItem'

type DocumentListProps = {
  documents: DocumentSummary[]
  disabled: boolean
  onDelete: (docId: string) => void
}

function DocumentList({ documents, disabled, onDelete }: DocumentListProps) {
  return (
    <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white shadow-sm">
      {documents.map((document) => (
        <DocumentListItem
          key={document.docId}
          document={document}
          disabled={disabled}
          onDelete={() => {
            if (window.confirm(`Delete ${document.filename}?`)) onDelete(document.docId)
          }}
        />
      ))}
    </ul>
  )
}

export default DocumentList
