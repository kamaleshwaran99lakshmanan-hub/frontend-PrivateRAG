import { FileText, Trash2 } from 'lucide-react'
import { Link } from 'react-router-dom'
import type { DocumentSummary } from '../../../shared/contracts'
import IconButton from '../ui/IconButton'
import StatusPill from '../ui/StatusPill'

type DocumentListItemProps = {
  document: DocumentSummary
  disabled: boolean
  onDelete: () => void
}

function DocumentListItem({ document, disabled, onDelete }: DocumentListItemProps) {
  const { docId, filename, chunkCount, pageCount, createdAt } = document
  return (
    <li className="flex items-center gap-3 px-4 py-3">
      <FileText className="h-5 w-5 shrink-0 text-[#385B7E]" aria-hidden />
      <div className="min-w-0 flex-1">
        <Link to={`/document/${docId}`} className="block truncate font-medium text-slate-800 hover:underline">
          {filename}
        </Link>
        <p className="text-sm text-slate-500">
          {new Date(createdAt).toLocaleDateString(undefined, { dateStyle: 'medium' })} · {chunkCount} chunks
          {pageCount ? ` · ${pageCount} pages` : ''}
        </p>
      </div>
      <span className="hidden sm:block">
        <StatusPill tone="success">Indexed</StatusPill>
      </span>
      <Link
        to={`/document/${docId}`}
        className="rounded-lg border border-gray-300 bg-gray-100 px-3 py-1.5 text-sm font-medium text-gray-800 hover:bg-gray-200"
      >
        Analyze
      </Link>
      <IconButton label={`Delete ${filename}`} onClick={onDelete} disabled={disabled}>
        <Trash2 className="h-4 w-4" aria-hidden />
      </IconButton>
    </li>
  )
}

export default DocumentListItem
