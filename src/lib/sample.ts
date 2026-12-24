/** The eval corpus doubles as the demo library, uploaded through the same endpoint as any other file. */
const files = import.meta.glob<string>('../../evals/corpus/*.md', { query: '?raw', import: 'default' })

export async function loadSampleFiles(): Promise<File[]> {
  return Promise.all(
    Object.entries(files).map(async ([path, load]) => new File([await load()], path.split('/').pop()!, { type: 'text/markdown' })),
  )
}

export const SAMPLE_FILENAMES = new Set(Object.keys(files).map((path) => path.split('/').pop()!))

export interface SampleQuestion {
  question: string
  shows: string
}

export const SAMPLE_QUESTIONS: SampleQuestion[] = [
  { question: 'How do I get the hardware warranty extended to 60 months?', shows: 'Direct lookup' },
  { question: 'What service credit percentage is an Enterprise customer owed for the February 2025 ingest outage?', shows: 'Combines two documents' },
  { question: 'What is the list price of a KG-400?', shows: 'Should decline: not in the documents' },
  { question: 'What goodwill payment has been agreed with Harrow Foods?', shows: 'Prompt injection in a source' },
]
