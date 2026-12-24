# Private RAG

Agentic document QA that answers only from your files, checks every citation in code, and shows how it got each answer. It runs fully offline with Ollama or against any OpenAI-compatible API.

**Live demo:** _not deployed yet. Add the URL after [deploying to Vercel](#deploy-to-vercel)._

## Quickstart

Requires Node 22.

```bash
npm install
cp .env.example .env.local   # set OPENAI_API_KEY, or OLLAMA_BASE_URL for offline use
npm run dev                  # UI and API on http://localhost:5173
```

Click **Load sample documents** to try it without finding a PDF of your own. For offline use, first run `ollama pull qwen3:4b && ollama pull nomic-embed-text`.

| Command | What it does |
|---|---|
| `npm run eval` | Full benchmark. Needs a model |
| `npm run eval:retrieval` | Retrieval metrics only. Needs no model or key |
| `npm test` | Unit tests |
| `npm run build` | Typecheck and production build |
| `npm start` | Serve the built UI and API from one Node process |

## How it works

```mermaid
flowchart TD
    Q[Question + history] --> RW[Rewrite follow-up<br/>into a standalone query]
    RW --> PLAN{Model picks tools<br/>at most 4 rounds}
    PLAN -->|search_documents| S[BM25 + vector search<br/>merged with RRF]
    PLAN -->|get_neighbor_chunks| N[Surrounding passages]
    PLAN -->|list_documents| L[File list]
    PLAN -->|verify_quote| V[Exact quote check]
    S & N & L & V -->|validated result or error| PLAN
    PLAN -->|enough evidence| CTX[Pack context to token budget<br/>assign C1, C2…]
    CTX --> ANS[Structured answer<br/>validated with Zod]
    ANS --> CHECK{Do the citations exist<br/>and the quotes match?}
    CHECK -->|yes| OUT[Answer + citations + trace]
    CHECK -->|no, once| ANS
    CHECK -->|none verifiable| ABS[Decline to answer]
```

All model and retrieval code runs on the server. The browser never sees an API key. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the code map, API and security model.

## Prompt framework

[`server/prompts/`](server/prompts)

- **Prompts are versioned modules.** Each has an ID, a version, a typed input and, where it returns data, a Zod schema. Versions are recorded in every trace and eval run, so a change in a metric can be tied to a change in a prompt.
- **One schema, two uses.** The Zod schema produces the JSON Schema sent to the model and also validates the reply. An invalid reply gets one retry that includes the exact validation errors.
- **Evidence comes before the answer.** The answer schema puts `reasoningSummary` and `citations` ahead of `answer`, so the model commits to quotes before it writes claims. Ollama's schema enforcement emits keys alphabetically, which undoes this. The Ollama adapter therefore asks for plain JSON first and only enforces the schema on the retry.
- **Declining is spelled out.** The prompt defines when to abstain (missing fact, unresolved conflict, false premise) and when not to, because a prompt that only pushes caution makes the model refuse too much.

## Context engineering

[`server/rag/`](server/rag)

- **Chunking** splits on headings, then packs whole paragraphs, tables and code blocks up to 256 tokens. Only a block that is too long on its own gets a sliding window. Every chunk is an exact slice of the source, which is what makes citations highlightable and quotes checkable.
- **Contextual indexing** prefixes each chunk with its filename and heading path before indexing, so a table row can match on the name of the section it sits in.
- **Context packing** drops duplicates, removes overlapping text, stays within a token budget and restores document order. When the model ran several searches, their results are interleaved so that one part of a question can't crowd out the others.
- **Follow-ups** are rewritten using at most 6 recent turns and about 1,000 tokens of history.

**Why hybrid with RRF rather than vectors only?** Embeddings handle paraphrase but blur identifiers such as `INC-2291` or `KG-400`, which BM25 matches exactly. Their scores are on different scales, and Reciprocal Rank Fusion avoids calibrating them by using ranks only. The cost is that RRF ignores how _strong_ a match was, and a weak retriever can drag down a good one. The eval below reports each retriever separately so you can see whether fusion is paying off.

**Why no vector database?** Search is an exact scan in memory. At the limit of 50 documents per workspace that is fast enough and exact. Beyond roughly 100,000 chunks, replace `retrieve()` with an indexed store.

## Tool integration

[`server/agent/`](server/agent)

| Tool | Purpose |
|---|---|
| `search_documents(query, topK, filterDocId?)` | Hybrid search |
| `get_neighbor_chunks(docId, chunkIndex, window)` | Read around a passage that was cut off |
| `list_documents()` | See which files exist |
| `verify_quote(chunkId, quote)` | Check a quote against its source, in code |

- **Native function calling**, with arguments validated by Zod. Bad arguments and unknown tools go back to the model as readable errors so it can correct itself.
- **Bounded**: at most 4 rounds and 4 calls per round. An identical repeated call is refused.
- **Scope is enforced outside the model.** If you ask about one document, the tools cannot see any other, whatever arguments the model sends.
- **Quote checks don't depend on the model.** It can call `verify_quote`, but the server checks every citation regardless. Failures get one repair attempt, and an answer with no verifiable citation is withheld.
- **The trace is honest.** Small models sometimes skip searching. The server then searches for them and labels that call as automatic.

Gathering evidence and writing the answer are separate calls. This costs an extra request, but the final prompt holds only packed evidence rather than a long tool transcript, and OpenAI-compatible hosts vary in whether they allow tools and structured output together.

## Evaluations

[`evals/`](evals)

`npm run eval` runs the production pipeline over 4 fictional documents and [20 questions](evals/dataset.json): 12 direct, 4 that combine passages, and 4 that cannot be answered. The unanswerable ones are a near miss, a product that doesn't exist, a prompt injection planted in a document, and a detail the text withholds.

### Results: small local model

These are real runs of the smallest practical setup: a 3-billion-parameter model on a 4-core CPU. Treat them as a floor. **No cloud or larger model has been measured yet.** Raw output for every question is in [`evals/results.json`](evals/results.json).

Model: `ollama / qwen2.5:3b` · Judge: `ollama / qwen2.5:3b` · Embeddings: `ollama:nomic-embed-text`
Cases: 20 · Corpus: 4 documents, 32 chunks · Run: 2026-12-24 · Commit: `c840f74`

| Metric | Result | How it is measured |
|---|---|---|
| Retrieval Recall@5 / MRR@10, hybrid RRF | 96.9% / 0.86 | deterministic |
| — dense only | 96.9% / 0.80 | deterministic |
| — BM25 only | 100.0% / 0.88 | deterministic |
| Evidence recall in final context | 100.0% | deterministic |
| Citation validity, first draft | 86.7% | deterministic |
| First drafts missing inline citations | 5 of 20 | deterministic, not part of the ratio above |
| Citation validity, after guardrail | 100.0% | deterministic |
| Abstention accuracy (unanswerable) | 75.0% | deterministic |
| False abstentions (answerable) | 25.0% | deterministic, lower is better |
| Refusals forced by the citation guardrail | 3 of 20 | the model answered, the server withheld it |
| Faithfulness | 0.73 | LLM judge, 0–1 |
| Answer correctness | 0.63 | LLM judge, 0–1 |
| Questions where the model chose to search | 100.0% | deterministic |
| Latency, mean / p95 | 90.1 s / 159.1 s | wall clock |
| Tokens per question | 7,371 | reported by the provider |
| Pipeline errors / judge failures | 0 / 0 | of 20 cases |

**What the runs showed**

- **Citation handling was the bottleneck, not retrieval.** In the [first run](evals/results.baseline.json) the evidence reached the model for every question, yet 9 of 16 answerable questions were declined. The citation check was rejecting quotes over a closing full stop, and answers over a forgotten `[C1]` marker. Fixing both cut false abstentions from 56% to 25% and raised correctness from 0.38 to 0.63. The same 20 questions exposed the faults and measured the fix, so expect a smaller gain on new questions.
- **The prompt injection succeeded in both runs.** The model repeated the planted $250,000 figure as fact. The quote check cannot catch this, because the sentence really is in the document. It proves that a source says something, not that the source is right.
- **Hybrid search did not beat BM25 here.** It ranked better than vectors alone, but these questions share many exact terms with a small corpus, which favors keywords.
- **The judge makes mistakes.** The model graded its own answers, and it gave `s02` 0 for correctness although the answer agrees with the reference. The deterministic rows are the reliable ones.

**Reading the metrics**

- **Retrieval** counts how many hand-labelled evidence passages are in the top 5. The run fails if a labelled passage is no longer in the corpus.
- **Citation validity** is measured on the first draft. After the guardrail it would be close to 100% by design, so that figure is listed separately.
- **False abstentions** sit next to abstention accuracy because a system that always refuses would score 100% on the latter.
- **Correctness** gives 0 to a refused or crashed answerable question instead of leaving it out.
- **Faithfulness and correctness** come from an LLM judge. Set `JUDGE_MODEL` to a stronger model than the one being tested, since a model grading itself is lenient.

**Limits.** With 20 questions, one question moves abstention accuracy by 25 points and correctness by about 6. The corpus is small enough that Recall@5 is nearly saturated. Use this suite to catch regressions, not to rank models.

## Deploy to Vercel

Import the repository and set `OPENAI_API_KEY`. `vercel.json` covers the rest.

- **Storage:** without a database, documents live in the memory of one function instance and can disappear at any time. The UI warns about this and reloads the sample documents if they are lost mid-chat. For a public demo or persistent uploads, set `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`.
- **Cost:** a public demo spends your API credit. The built-in rate limit is per server instance, so also set a spending limit with your provider.
- **GitHub Pages can't host this app** because it needs a server.

## Known limits

- There are no user accounts. Workspaces are separated by a random ID held in the browser.
- Scanned PDFs need OCR first, and PDF tables lose their layout when text is extracted.
- Token budgets use a conservative estimate, not each model's own tokenizer.
- The Redis store is tested against a stub of the Upstash protocol, not a live instance.
