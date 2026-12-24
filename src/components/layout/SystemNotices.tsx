import type { HealthResponse } from '../../../shared/contracts'
import Notice from '../ui/Notice'

/** Says plainly when the deployment is running in a reduced mode. */
function SystemNotices({ health }: { health: HealthResponse | null }) {
  if (!health) return null
  const notices = [
    !health.llm.configured &&
      'No language model is configured on the server, so questions cannot be answered yet. Set OPENAI_API_KEY or OLLAMA_BASE_URL (see .env.example).',
    health.llm.configured &&
      !health.embeddings.semantic &&
      'No embedding model is configured. Search is matching words, not meaning.',
    !health.storage.durable && 'This demo keeps documents in memory. Uploads can disappear when the server restarts.',
  ].filter((notice) => notice !== false)

  return notices.length === 0 ? null : (
    <Notice>
      {notices.map((notice) => (
        <p key={notice}>{notice}</p>
      ))}
    </Notice>
  )
}

export default SystemNotices
