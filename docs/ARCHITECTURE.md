# Architecture

The [README](../README.md) covers the design decisions. This page is a map of the code.

## Layout

```
api/[route].ts       The single Vercel function; re-exports the router in server/http/handlers.ts
server/
  config.ts          Environment variables → one validated, typed config
  llm/               provider.ts (factory), openai.ts, ollama.ts, localEmbedder.ts,
                     structured.ts (Zod-validated JSON with one retry), http.ts (timeouts, retries)
  rag/               parser.ts → chunker.ts → ingest.ts → bm25.ts + retriever.ts → contextBuilder.ts
                     quotes.ts (deterministic quote check)
  prompts/           Versioned templates, each with a typed input and a Zod output schema
  agent/             agent.ts (the loop), tools.ts (four tools), citations.ts (audit and guardrail)
  store/             File, memory and Redis stores behind one interface
  http/              handlers.ts (the API), nodeAdapter.ts, node.ts (self-hosting), rateLimit.ts
shared/              Types and Zod schemas used by both sides
src/                 React app. src/lib holds the API client and hooks
evals/               corpus/, dataset.json, run.ts, metrics.ts, judge.ts, report.ts
tests/               Vitest
```

`handlers.ts` uses Web-standard `Request` and `Response`, so Vercel, the Vite dev server and the
standalone Node server run the same code. Server imports end in `.js` because Vercel runs these
files as native ES modules without bundling them.

## API

Every route except `/api/health` needs an `x-workspace-id` header containing a UUID.

| Route | Purpose |
|---|---|
| `GET /api/health` | Configured model, embeddings and storage. Never includes keys |
| `POST /api/ingest` | Multipart `files`. Reports failures per file |
| `GET /api/documents` | List of documents, or one with its text and chunk offsets with `?id=` |
| `DELETE /api/documents?id=` | Delete a document |
| `POST /api/chat` | `{ question, history?, docId? }` → answer, citations and trace |

Errors have the form `{ "error": { "code", "message" } }`.

## Invariants

- **A chunk is an exact slice of its document**: `chunk.text === doc.text.slice(...chunk.charRange)`.
  Highlighting, quote checks and compact storage all rely on this.
- **Citation IDs are stable within a request.** The planner, the answer and the trace all mean the same
  chunk by `C3`.
- **Vectors are only compared within one embedding model.** The model's name is stored with each
  document, and a mismatch returns `409 stale_index`.
- **Model output is untrusted.** Tool arguments, structured answers and citations are all validated.

## Security model

- The browser creates a random workspace UUID, and it acts like an unlisted link: anyone who has it can
  read that workspace. This separates visitors to a demo. It is not authentication.
- The `/login` screen from the original design has no backend and is not linked.
- Uploaded text is marked as data in every prompt and cannot forge source tags. Prompt injection is
  reduced, not eliminated, which is why the dataset includes an injection case.
