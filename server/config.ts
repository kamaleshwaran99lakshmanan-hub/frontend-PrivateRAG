import { z } from 'zod'
import { AppError } from './errors.js'

const blankAsUnset = (value: unknown) =>
  typeof value === 'string' && value.trim() === '' ? undefined : value
const optionalString = z.preprocess(blankAsUnset, z.string().trim().optional())
const optionalUrl = z.preprocess(blankAsUnset, z.url().optional())
const int = (fallback: number, min: number, max: number) =>
  z.preprocess(blankAsUnset, z.coerce.number().int().min(min).max(max).default(fallback))

const EnvSchema = z.object({
  LLM_PROVIDER: z.preprocess(blankAsUnset, z.enum(['openai', 'ollama']).optional()),
  LLM_TIMEOUT_MS: int(55_000, 1_000, 3_600_000),

  OPENAI_API_KEY: optionalString,
  OPENAI_BASE_URL: optionalUrl,
  OPENAI_MODEL: optionalString,
  OPENAI_EMBEDDING_MODEL: optionalString,

  OLLAMA_BASE_URL: optionalUrl,
  OLLAMA_MODEL: optionalString,
  OLLAMA_EMBEDDING_MODEL: optionalString,
  OLLAMA_NUM_CTX: int(8_192, 2_048, 262_144),

  EMBEDDING_PROVIDER: z.preprocess(blankAsUnset, z.enum(['openai', 'ollama', 'local']).optional()),

  CHUNK_SIZE_TOKENS: int(256, 32, 2_048),
  CHUNK_OVERLAP_TOKENS: int(40, 0, 512),
  CONTEXT_BUDGET_TOKENS: int(3_000, 256, 100_000),
  AGENT_MAX_STEPS: int(4, 1, 8),

  UPSTASH_REDIS_REST_URL: optionalUrl,
  UPSTASH_REDIS_REST_TOKEN: optionalString,
  DATA_DIR: z.preprocess(blankAsUnset, z.string().default('.data')),
  VERCEL: optionalString,
  RATE_LIMIT_PER_MINUTE: int(20, 0, 10_000),
})

export interface AppConfig {
  llm:
    | { kind: 'openai'; apiKey: string; baseUrl: string; model: string }
    | { kind: 'ollama'; baseUrl: string; model: string; numCtx: number }
    | null
  embeddings:
    | { kind: 'openai'; apiKey: string; baseUrl: string; model: string }
    | { kind: 'ollama'; baseUrl: string; model: string }
    | { kind: 'local' }
  llmTimeoutMs: number
  chunking: { chunkSizeTokens: number; overlapTokens: number }
  contextBudgetTokens: number
  maxSteps: number
  storage:
    | { kind: 'redis'; url: string; token: string }
    | { kind: 'file'; dir: string }
    | { kind: 'memory' }
  rateLimitPerMinute: number
}

const OPENAI_URL = 'https://api.openai.com/v1'
const trimSlash = (url: string) => url.replace(/\/+$/, '')

export function loadConfig(env: Record<string, string | undefined> = process.env): AppConfig {
  const parsed = EnvSchema.safeParse(env)
  if (!parsed.success) {
    // Names the offending variables but never echoes their values.
    const names = [...new Set(parsed.error.issues.map((issue) => issue.path.join('.')))]
    throw new AppError(500, 'invalid_config', `Invalid environment variables: ${names.join(', ')}`)
  }
  const e = parsed.data

  // An explicit LLM_PROVIDER wins. Otherwise Ollama wins if configured, so that
  // setting up the private path never silently keeps sending text to a cloud API.
  const kind =
    e.LLM_PROVIDER ?? (e.OLLAMA_BASE_URL ? 'ollama' : e.OPENAI_API_KEY ? 'openai' : null)

  const openaiUrl = trimSlash(e.OPENAI_BASE_URL ?? OPENAI_URL)
  const ollamaUrl = trimSlash(e.OLLAMA_BASE_URL ?? 'http://localhost:11434').replace(/\/v1$/, '')

  let llm: AppConfig['llm'] = null
  if (kind === 'openai' && e.OPENAI_API_KEY) {
    llm = {
      kind,
      apiKey: e.OPENAI_API_KEY,
      baseUrl: openaiUrl,
      model: e.OPENAI_MODEL ?? 'gpt-4.1-mini',
    }
  } else if (kind === 'ollama') {
    llm = { kind, baseUrl: ollamaUrl, model: e.OLLAMA_MODEL ?? 'qwen3:4b', numCtx: e.OLLAMA_NUM_CTX }
  }

  // Groq and several other OpenAI-compatible hosts have no embeddings endpoint, so
  // API embeddings are only assumed for OpenAI itself or when a model is named.
  const embeddingKind =
    e.EMBEDDING_PROVIDER ??
    (llm?.kind === 'ollama'
      ? 'ollama'
      : llm?.kind === 'openai' && (openaiUrl === OPENAI_URL || e.OPENAI_EMBEDDING_MODEL)
        ? 'openai'
        : 'local')
  let embeddings: AppConfig['embeddings'] = { kind: 'local' }
  if (embeddingKind === 'openai') {
    if (!e.OPENAI_API_KEY) {
      throw new AppError(500, 'invalid_config', 'EMBEDDING_PROVIDER=openai requires OPENAI_API_KEY')
    }
    embeddings = {
      kind: 'openai',
      apiKey: e.OPENAI_API_KEY,
      baseUrl: openaiUrl,
      model: e.OPENAI_EMBEDDING_MODEL ?? 'text-embedding-3-small',
    }
  } else if (embeddingKind === 'ollama') {
    embeddings = {
      kind: 'ollama',
      baseUrl: ollamaUrl,
      model: e.OLLAMA_EMBEDDING_MODEL ?? 'nomic-embed-text',
    }
  }

  if (e.CHUNK_OVERLAP_TOKENS * 2 > e.CHUNK_SIZE_TOKENS) {
    throw new AppError(500, 'invalid_config', 'CHUNK_OVERLAP_TOKENS must be at most half of CHUNK_SIZE_TOKENS')
  }

  return {
    llm,
    embeddings,
    llmTimeoutMs: e.LLM_TIMEOUT_MS,
    chunking: { chunkSizeTokens: e.CHUNK_SIZE_TOKENS, overlapTokens: e.CHUNK_OVERLAP_TOKENS },
    contextBudgetTokens: e.CONTEXT_BUDGET_TOKENS,
    maxSteps: e.AGENT_MAX_STEPS,
    storage:
      e.UPSTASH_REDIS_REST_URL && e.UPSTASH_REDIS_REST_TOKEN
        ? { kind: 'redis', url: trimSlash(e.UPSTASH_REDIS_REST_URL), token: e.UPSTASH_REDIS_REST_TOKEN }
        : e.VERCEL
          ? { kind: 'memory' }
          : { kind: 'file', dir: e.DATA_DIR },
    rateLimitPerMinute: e.RATE_LIMIT_PER_MINUTE,
  }
}
