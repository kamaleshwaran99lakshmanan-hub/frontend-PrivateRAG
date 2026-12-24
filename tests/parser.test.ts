import { describe, expect, it } from 'vitest'
import { chunkDocument } from '../server/rag/chunker.js'
import { parseDocument } from '../server/rag/parser.js'

/** Builds a minimal valid PDF with one line of text per page. */
function makePdf(pages: string[]): Uint8Array {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${4 + i * 2} 0 R`).join(' ')}] >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    ...pages.flatMap((text, i) => {
      const stream = `BT /F1 12 Tf 72 720 Td (${text}) Tj ET`
      return [
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${5 + i * 2} 0 R /Resources << /Font << /F1 3 0 R >> >> >>`,
        `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
      ]
    }),
  ]
  let pdf = '%PDF-1.4\n'
  const offsets = objects.map((body, i) => {
    const offset = pdf.length
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`
    return offset
  })
  const xref = pdf.length
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  pdf += offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')
  pdf += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`
  return new TextEncoder().encode(pdf)
}

describe('parseDocument', () => {
  it('extracts PDF text with page numbers', async () => {
    const parsed = await parseDocument('a.pdf', makePdf(['First page text', 'Second page text']))
    expect(parsed.text).toBe('First page text\n\nSecond page text\n\n')
    const chunks = chunkDocument({ ...parsed, docId: 'd', filename: 'a.pdf' }, { chunkSizeTokens: 5, overlapTokens: 0 })
    expect(chunks.map((c) => [c.page, c.text])).toEqual([[1, 'First page text'], [2, 'Second page text']])
  })
  it('explains why a PDF without text cannot be indexed', async () => {
    await expect(parseDocument('scan.pdf', makePdf(['']))).rejects.toMatchObject({ code: 'no_text_layer' })
  })
  it('rejects files that only claim to be PDF or text', async () => {
    await expect(parseDocument('a.pdf', new TextEncoder().encode('hello'))).rejects.toMatchObject({ code: 'invalid_pdf' })
    await expect(parseDocument('a.txt', new Uint8Array([0xff, 0xfe, 0x00]))).rejects.toMatchObject({ code: 'unsupported_encoding' })
    await expect(parseDocument('a.md', new TextEncoder().encode(' \n'))).rejects.toMatchObject({ code: 'empty_document' })
  })
  it('normalizes line endings and the byte order mark', async () => {
    const { text } = await parseDocument('a.txt', new TextEncoder().encode('\uFEFFa\r\nb  \r\n'))
    expect(text).toBe('a\nb\n')
  })
})
