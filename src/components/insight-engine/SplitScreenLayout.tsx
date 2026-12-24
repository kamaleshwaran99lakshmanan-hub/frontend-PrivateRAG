import type { ReactNode } from 'react'

/** Side by side on large screens. On small ones the chat comes first and the document sits below it. */
function SplitScreenLayout({ document, chat }: { document: ReactNode; chat: ReactNode }) {
  return (
    <div className="mx-auto grid max-w-7xl gap-4 p-4 lg:h-[calc(100vh-4rem)] lg:grid-cols-2">
      <section aria-label="Document" className="order-2 flex h-[80vh] min-h-0 flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm lg:order-1 lg:h-auto">
        {document}
      </section>
      <section aria-label="Assistant" className="order-1 flex h-[85vh] min-h-0 flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm lg:order-2 lg:h-auto">
        {chat}
      </section>
    </div>
  )
}

export default SplitScreenLayout
