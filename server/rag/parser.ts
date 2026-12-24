import { AppError } from '../errors.js'

export interface ParsedDocument {
  text: string
  mimeType: string
  /** Start offset of each PDF page within `text`. */
  pageStarts?: number[]
}

const TEXT_TYPES: Record<string, string> = {
  md: 'text/markdown',
  markdown: 'text/markdown',
  txt: 'text/plain',
}

const normalize = (text: string) =>
  text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replaceAll('\0', '').replace(/[ \t]+$/gm, '')

/** Turns an upload into normalized text. All chunk offsets refer to this text, not to the original bytes. */
export async function parseDocument(filename: string, bytes: Uint8Array): Promise<ParsedDocument> {
  const extension = filename.split('.').pop()?.toLowerCase() ?? ''
  if (extension === 'pdf') return parsePdf(bytes)

  const mimeType = TEXT_TYPES[extension]
  if (!mimeType) {
    throw new AppError(415, 'unsupported_type', 'Unsupported file type. Upload a PDF, Markdown or TXT file.')
  }
  let decoded: string
  try {
    decoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    throw new AppError(415, 'unsupported_encoding', 'The file is not valid UTF-8 text.')
  }
  const text = normalize(decoded)
  if (!text.trim()) throw new AppError(422, 'empty_document', 'The file contains no text.')
  return { text, mimeType }
}

async function parsePdf(bytes: Uint8Array): Promise<ParsedDocument> {
  if (new TextDecoder('latin1').decode(bytes.subarray(0, 1024)).indexOf('%PDF-') === -1) {
    throw new AppError(422, 'invalid_pdf', 'The file is not a valid PDF.')
  }
  let pages: string[]
  try {
    // Loaded lazily: pdf.js is by far the heaviest dependency and only ingestion needs it.
    const { extractText } = await import('unpdf')
    pages = (await extractText(bytes)).text
  } catch {
    throw new AppError(422, 'invalid_pdf', 'The PDF could not be read. It may be encrypted or damaged.')
  }
  let text = ''
  const pageStarts: number[] = []
  for (const page of pages) {
    pageStarts.push(text.length)
    text += `${normalize(page).trim()}\n\n`
  }
  if (!text.trim()) {
    throw new AppError(422, 'no_text_layer', 'No text found. Scanned PDFs need OCR before they can be indexed.')
  }
  return { text, mimeType: 'application/pdf', pageStarts }
}
