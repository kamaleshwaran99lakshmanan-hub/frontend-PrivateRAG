import { z } from 'zod'
import type { DocumentSummary, RetrievalScores } from '../../shared/contracts.js'
import type { Embedder, ToolSpec } from '../llm/types.js'
import { toJsonSchema } from '../llm/structured.js'
import { CitationRegistry, renderSource } from '../rag/contextBuilder.js'
import { quoteExists } from '../rag/quotes.js'
import { retrieve } from '../rag/retriever.js'
import type { Chunk, IndexedChunk, StoredDocument } from '../rag/types.js'

export interface EvidenceEntry {
  chunk: Chunk
  source: 'search' | 'neighbor'
  scores: RetrievalScores | null
}

/** Per-request state shared by the tools. The model only ever sees what tools return as text. */
export class ToolContext {
  readonly registry = new CitationRegistry()
  /** Chunks gathered so far, keyed by chunk ID. */
  readonly evidence = new Map<string, EvidenceEntry>()
  /** Chunk IDs from each search, best first. Used to share the context budget fairly across searches. */
  readonly searches: string[][] = []
  readonly documents: StoredDocument[]

  constructor(
    documents: StoredDocument[],
    readonly embedder: Embedder,
    /** When the user is asking about one document, no tool can see any other. */
    readonly scopedDocId?: string,
  ) {
    this.documents = scopedDocId ? documents.filter((doc) => doc.summary.docId === scopedDocId) : documents
  }

  add(entry: EvidenceEntry): string {
    const existing = this.evidence.get(entry.chunk.chunkId)
    if (!existing) this.evidence.set(entry.chunk.chunkId, entry)
    else if (entry.scores && (existing.scores?.rrf ?? 0) < entry.scores.rrf) {
      existing.scores = entry.scores
      existing.source = 'search'
    }
    return this.registry.register(entry.chunk)
  }

  findDocument(reference: string): StoredDocument | undefined {
    const wanted = reference.trim().toLowerCase()
    return this.documents.find(
      ({ summary }) => summary.docId === wanted || summary.filename.toLowerCase() === wanted,
    )
  }
}

export interface ToolOutcome {
  ok: boolean
  /** Sent to the model. */
  content: string
  /** Shown in the trace. */
  summary: string
}

interface Tool<Schema extends z.ZodType> {
  name: string
  description: string
  schema: Schema
  run(args: z.output<Schema>, context: ToolContext): Promise<ToolOutcome> | ToolOutcome
}

const defineTool = <Schema extends z.ZodType>(tool: Tool<Schema>) => tool

const fail = (message: string): ToolOutcome => ({ ok: false, content: `ERROR: ${message}`, summary: message })

const unknownDocument = (reference: string, context: ToolContext) =>
  fail(
    `No document "${reference}". Available: ${context.documents.map((d) => `${d.summary.docId} (${d.summary.filename})`).join(', ')}`,
  )

const searchDocuments = defineTool({
  name: 'search_documents',
  description: 'Hybrid semantic and keyword search over the indexed documents. Returns the best matching passages.',
  schema: z.object({
    query: z.string().trim().min(2).max(500).describe('What to look for. Include specific names, numbers and terms'),
    topK: z.coerce.number().int().min(1).max(8).default(5).describe('Number of passages, 1 to 8'),
    filterDocId: z
      .string()
      .nullish()
      .describe('Only search this document. Omit it unless list_documents or a result gave you the id'),
  }),
  async run({ query, topK, filterDocId }, context) {
    let documents = context.documents
    if (filterDocId) {
      const match = context.findDocument(filterDocId)
      if (!match) return unknownDocument(filterDocId, context)
      documents = [match]
    }
    const chunks: IndexedChunk[] = documents.flatMap((doc) => doc.chunks)
    const results = await retrieve(query, chunks, context.embedder, { topK })
    context.searches.push(results.map(({ chunk }) => chunk.chunkId))
    if (results.length === 0) return { ok: true, content: 'No passages matched.', summary: 'No passages matched' }

    const rendered = results.map(({ chunk, scores }) => {
      const id = context.add({ chunk, scores, source: 'search' })
      return `${renderSource(id, chunk)}\n(docId=${chunk.docId}, chunkIndex=${chunk.chunkIndex})`
    })
    const ids = results.map(({ chunk }) => context.registry.register(chunk))
    return { ok: true, content: rendered.join('\n'), summary: `${results.length} passages: ${ids.join(', ')}` }
  },
})

const getNeighborChunks = defineTool({
  name: 'get_neighbor_chunks',
  description: 'Returns the passages directly before and after a passage, for when a result is cut off.',
  schema: z.object({
    docId: z.string().min(1).describe('docId shown under the search result'),
    chunkIndex: z.coerce.number().int().min(0).describe('chunkIndex shown under the search result'),
    window: z.coerce.number().int().min(1).max(3).default(1).describe('Passages to fetch on each side, 1 to 3'),
  }),
  run({ docId, chunkIndex, window }, context) {
    const document = context.findDocument(docId)
    if (!document) return unknownDocument(docId, context)
    if (chunkIndex >= document.chunks.length) {
      return fail(`chunkIndex must be between 0 and ${document.chunks.length - 1}.`)
    }
    const neighbors = document.chunks.filter(
      (chunk) => chunk.chunkIndex !== chunkIndex && Math.abs(chunk.chunkIndex - chunkIndex) <= window,
    )
    const rendered = neighbors.map((chunk) =>
      renderSource(context.add({ chunk, scores: null, source: 'neighbor' }), chunk),
    )
    const ids = neighbors.map((chunk) => context.registry.register(chunk))
    return {
      ok: true,
      content: rendered.join('\n') || 'This passage has no neighbors.',
      summary: `${neighbors.length} neighbors: ${ids.join(', ') || 'none'}`,
    }
  },
})

const listDocuments = defineTool({
  name: 'list_documents',
  description: 'Lists the indexed documents with their ids, sizes and section titles.',
  schema: z.object({}),
  run(_args, context) {
    const describe = ({ docId, filename, chunkCount, pageCount, sections }: DocumentSummary) => ({
      docId, filename, chunkCount, pageCount, sections: sections.slice(0, 25),
    })
    return {
      ok: true,
      content: JSON.stringify(context.documents.map((doc) => describe(doc.summary))),
      summary: `${context.documents.length} documents`,
    }
  },
})

const verifyQuote = defineTool({
  name: 'verify_quote',
  description: 'Checks whether a quote appears word for word in a passage.',
  schema: z.object({
    chunkId: z.string().min(1).describe('Source id such as C1'),
    quote: z.string().min(3).max(1_000).describe('The exact text to look for'),
  }),
  run({ chunkId, quote }, context) {
    const source = context.registry.resolve(chunkId)
    if (!source) return fail(`Unknown source "${chunkId}". Use an id from an earlier result, such as C1.`)
    const found = quoteExists(quote, source.chunk.text)
    return {
      ok: true,
      content: JSON.stringify({ source: source.citationId, found }),
      summary: found ? `Quote found in ${source.citationId}` : `Quote NOT found in ${source.citationId}`,
    }
  },
})

const TOOLS = [searchDocuments, getNeighborChunks, listDocuments, verifyQuote] as const

export const TOOL_SPECS: ToolSpec[] = TOOLS.map((tool) => ({
  name: tool.name,
  description: tool.description,
  parameters: toJsonSchema(tool.schema, 'input'),
}))

/**
 * Validates and runs one tool call. Bad names and bad arguments come back as
 * readable errors rather than exceptions, so the model can correct itself.
 */
export async function executeTool(
  name: string,
  rawArgs: unknown,
  context: ToolContext,
): Promise<ToolOutcome & { args: unknown }> {
  const tool = TOOLS.find((candidate) => candidate.name === name) as Tool<z.ZodType> | undefined
  if (!tool) {
    return { ...fail(`Unknown tool "${name}". Available: ${TOOLS.map((t) => t.name).join(', ')}`), args: rawArgs }
  }
  const parsed = tool.schema.safeParse(rawArgs)
  if (!parsed.success) {
    return { ...fail(`Invalid arguments. ${z.prettifyError(parsed.error)}`), args: rawArgs }
  }
  return { ...(await tool.run(parsed.data, context)), args: parsed.data }
}
