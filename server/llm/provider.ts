import type { AppConfig } from '../config.js'
import { AppError } from '../errors.js'
import { LocalHashEmbedder } from './localEmbedder.js'
import { OllamaEmbedder, OllamaProvider } from './ollama.js'
import { OpenAiEmbedder, OpenAiProvider } from './openai.js'
import type { Embedder, LlmProvider } from './types.js'

export function createLlm(config: AppConfig): LlmProvider {
  const { llm, llmTimeoutMs: timeoutMs } = config
  if (!llm) {
    throw new AppError(
      503,
      'llm_not_configured',
      'No LLM is configured. Set OPENAI_API_KEY or OLLAMA_BASE_URL on the server (see .env.example).',
    )
  }
  return llm.kind === 'openai'
    ? new OpenAiProvider({ ...llm, timeoutMs })
    : new OllamaProvider({ ...llm, timeoutMs })
}

export function createEmbedder(config: AppConfig): Embedder {
  const { embeddings, llmTimeoutMs: timeoutMs } = config
  switch (embeddings.kind) {
    case 'openai':
      return new OpenAiEmbedder({ ...embeddings, timeoutMs })
    case 'ollama':
      return new OllamaEmbedder({ ...embeddings, timeoutMs })
    case 'local':
      return new LocalHashEmbedder()
  }
}
