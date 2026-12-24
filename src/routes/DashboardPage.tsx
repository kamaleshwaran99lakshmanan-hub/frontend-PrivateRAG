import DocumentDashboardView from '../components/dashboard/DocumentDashboardView'
import EmptyDashboardView from '../components/dashboard/EmptyDashboardView'
import Notice from '../components/ui/Notice'
import SystemNotices from '../components/layout/SystemNotices'
import { useDocuments, useHealth } from '../lib/useDocuments'

function DashboardPage() {
  const health = useHealth()
  const { documents, busy, errors, upload, loadSample, remove } = useDocuments()

  return (
    <div className="mx-auto max-w-4xl space-y-4 px-4 py-8">
      <SystemNotices health={health} />
      {errors.length > 0 && (
        <Notice>
          {errors.map((error) => (
            <p key={error}>{error}</p>
          ))}
        </Notice>
      )}
      {documents === null ? (
        <p className="py-24 text-center text-slate-500">Loading documents…</p>
      ) : documents.length === 0 ? (
        <EmptyDashboardView busy={busy} onUpload={upload} onLoadSample={loadSample} />
      ) : (
        <DocumentDashboardView documents={documents} busy={busy} onUpload={upload} onDelete={remove} />
      )}
    </div>
  )
}

export default DashboardPage
