import { FlaskConical } from 'lucide-react'
import Button from '../ui/Button'
import UploadDropzone from './UploadDropzone'
import WelcomeBlock from './WelcomeBlock'

type EmptyDashboardViewProps = {
  busy: string | null
  onUpload: (files: File[]) => void
  onLoadSample: () => void
}

function EmptyDashboardView({ busy, onUpload, onLoadSample }: EmptyDashboardViewProps) {
  return (
    <div className="mx-auto max-w-xl py-12">
      <WelcomeBlock />
      <div className="mt-8 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="font-semibold text-slate-800">Try it with sample documents</h2>
        <p className="mb-4 mt-1 text-sm text-slate-600">
          Four technical documents about a fictional company: a datasheet, an SLA, an outage postmortem and a security
          policy.
        </p>
        <Button onClick={onLoadSample} disabled={busy !== null} icon={<FlaskConical className="h-5 w-5" aria-hidden />}>
          {busy ?? 'Load sample documents'}
        </Button>
      </div>
      <p className="my-4 text-center text-sm text-slate-500">or use your own</p>
      <UploadDropzone onFiles={onUpload} disabled={busy !== null} />
    </div>
  )
}

export default EmptyDashboardView
