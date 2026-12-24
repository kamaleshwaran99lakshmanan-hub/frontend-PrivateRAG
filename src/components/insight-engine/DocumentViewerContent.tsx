import { useEffect, useRef } from 'react'
import type { DocumentDetail } from '../../../shared/contracts'
import type { ViewerTarget } from './types'

type DocumentViewerContentProps = {
  document: DocumentDetail
  target: ViewerTarget | null
}

/** Shows the exact text that was indexed, so highlighted offsets always line up with what the model saw. */
function DocumentViewerContent({ document, target }: DocumentViewerContentProps) {
  const highlight = useRef<HTMLElement>(null)
  const range = target?.docId === document.docId ? target.charRange : null

  useEffect(() => {
    highlight.current?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [target, document])

  const { text } = document
  return (
    <div className="flex-1 overflow-y-auto px-5 py-4">
      <pre className="whitespace-pre-wrap break-words font-sans text-sm leading-relaxed text-slate-700">
        {range ? (
          <>
            {text.slice(0, range[0])}
            <mark ref={highlight} className="rounded bg-amber-100 text-slate-900 ring-2 ring-amber-300">
              {text.slice(...range)}
            </mark>
            {text.slice(range[1])}
          </>
        ) : (
          text
        )}
      </pre>
    </div>
  )
}

export default DocumentViewerContent
