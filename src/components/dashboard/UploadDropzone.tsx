import { CloudUpload } from 'lucide-react'
import { useRef, useState } from 'react'
import { ACCEPTED_EXTENSIONS } from '../../../shared/constants'

type UploadDropzoneProps = {
  onFiles: (files: File[]) => void
  disabled?: boolean
}

function UploadDropzone({ onFiles, disabled = false }: UploadDropzoneProps) {
  const input = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)

  const submit = (list: FileList | null) => {
    if (list?.length && !disabled) onFiles([...list])
  }

  return (
    <>
      <button
        type="button"
        disabled={disabled}
        onClick={() => input.current?.click()}
        onDragOver={(event) => {
          event.preventDefault()
          setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault()
          setDragging(false)
          submit(event.dataTransfer.files)
        }}
        className={`flex w-full flex-col items-center rounded-xl border-2 border-dashed px-6 py-8 text-center transition-colors focus:outline-none focus:ring-2 focus:ring-blue-600/40 disabled:opacity-50 ${
          dragging ? 'border-[#385B7E] bg-blue-50' : 'border-slate-300 bg-white hover:border-[#385B7E]'
        }`}
      >
        <CloudUpload className="h-7 w-7 text-[#385B7E]" aria-hidden />
        <span className="mt-2 font-medium text-slate-800">Drop files here, or click to browse</span>
        <span className="mt-1 text-sm text-slate-500">PDF, Markdown or TXT, up to 4 MB each</span>
      </button>
      <input
        ref={input}
        type="file"
        multiple
        hidden
        accept={ACCEPTED_EXTENSIONS.join(',')}
        onChange={(event) => {
          submit(event.target.files)
          // Allows choosing the same file again after a failure.
          event.target.value = ''
        }}
      />
    </>
  )
}

export default UploadDropzone
