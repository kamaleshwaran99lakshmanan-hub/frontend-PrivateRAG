import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'

const CaseSchema = z.object({
  id: z.string(),
  type: z.enum(['direct', 'synthesis', 'unanswerable']),
  question: z.string().min(1),
  reference: z.string().min(1),
  /** Verbatim spans that a correct answer depends on. */
  evidence: z.array(z.object({ file: z.string(), span: z.string().min(1) })),
  trap: z.string().optional(),
})
export type EvalCase = z.infer<typeof CaseSchema>

export interface CorpusFile {
  filename: string
  bytes: Uint8Array
}

const EVALS_DIR = import.meta.dirname

export async function loadCorpus(): Promise<CorpusFile[]> {
  const dir = join(EVALS_DIR, 'corpus')
  const names = (await readdir(dir)).filter((name) => name.endsWith('.md')).sort()
  return Promise.all(
    names.map(async (filename) => ({ filename, bytes: new Uint8Array(await readFile(join(dir, filename))) })),
  )
}

/** Loads the cases and fails if any labelled span is missing, so corpus edits can't silently skew recall. */
export async function loadDataset(corpus: CorpusFile[]): Promise<EvalCase[]> {
  const cases = z.array(CaseSchema).parse(JSON.parse(await readFile(join(EVALS_DIR, 'dataset.json'), 'utf8')))
  const texts = new Map(corpus.map((file) => [file.filename, new TextDecoder().decode(file.bytes)]))
  for (const { id, type, evidence } of cases) {
    if ((type === 'unanswerable') !== (evidence.length === 0)) {
      throw new Error(`Case ${id}: only unanswerable cases may have no evidence`)
    }
    for (const { file, span } of evidence) {
      if (!texts.get(file)?.includes(span)) throw new Error(`Case ${id}: span not found in ${file}: "${span}"`)
    }
  }
  return cases
}
