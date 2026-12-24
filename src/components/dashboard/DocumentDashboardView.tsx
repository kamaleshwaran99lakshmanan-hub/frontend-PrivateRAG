import { MessagesSquare } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import type { DocumentSummary } from '../../../shared/contracts'
import Button from '../ui/Button'
import DocumentList from './DocumentList'
import UploadDropzone from './UploadDropzone'

type DocumentDashboardViewProps = {
  documents: DocumentSummary[]
  busy: string | null
  onUpload: (files: File[]) => void
  onDelete: (docId: string) => void
}

function DocumentDashboardView({ documents, busy, onUpload, onDelete }: DocumentDashboardViewProps) {
  const navigate = useNavigate()
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold text-slate-800">Your documents</h1>
        <div>
          <Button onClick={() => navigate('/chat')} icon={<MessagesSquare className="h-5 w-5" aria-hidden />}>
            Ask across all documents
          </Button>
        </div>
      </div>
      <DocumentList documents={documents} disabled={busy !== null} onDelete={onDelete} />
      <UploadDropzone onFiles={onUpload} disabled={busy !== null} />
      <p role="status" className="text-center text-sm text-slate-600">
        {busy}
      </p>
    </div>
  )
}

export default DocumentDashboardView
