import type { Citation } from '../../../shared/contracts'

type CitationPillProps = {
  citation: Citation
  onOpen: () => void
}

/** Inline `[C1]` marker. Opens the cited passage in the document viewer. */
function CitationPill({ citation, onOpen }: CitationPillProps) {
  const { id, filename, section, page, quote, quoteVerified } = citation
  const place = [filename, section, page && `page ${page}`].filter(Boolean).join(' · ')
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`Open source ${id}: ${place}`}
      title={`${place}\n“${quote}”${quoteVerified ? '' : '\nThis quote was not found word for word in the source.'}`}
      className={`mx-0.5 rounded px-1.5 py-0.5 align-baseline text-xs font-semibold ring-1 ring-inset transition-colors focus:outline-none focus:ring-2 focus:ring-blue-600/50 ${
        quoteVerified
          ? 'bg-emerald-50 text-emerald-800 ring-emerald-600/30 hover:bg-emerald-100'
          : 'bg-amber-50 text-amber-800 ring-amber-600/40 hover:bg-amber-100'
      }`}
    >
      {id}
    </button>
  )
}

export default CitationPill
