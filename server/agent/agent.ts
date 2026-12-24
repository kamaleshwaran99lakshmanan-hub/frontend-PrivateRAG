import { randomUUID } from 'node:crypto'
import type {
  ChatMessage, ChatResponse, ExecutionTrace, LlmCallTrace, TokenUsage, ToolCallTrace,
} from '../../shared/contracts.js'
import type { ChatResult, Embedder, LlmMessage, LlmProvider } from '../llm/types.js'
import { addUsage, generateStructured, ZERO_USAGE } from '../llm/structured.js'
import {
  answerRepairPrompt, groundedQAPrompt, PROMPT_VERSIONS, queryRewritePrompt, toolPlannerPrompt,
} from '../prompts/index.js'
import { GroundedAnswerSchema, type GroundedAnswer } from '../prompts/groundedQA.js'
import { QueryRewriteSchema } from '../prompts/queryRewrite.js'
import { buildContext, type PackedContext } from '../rag/contextBuilder.js'
import type { Chunk, StoredDocument } from '../rag/types.js'
import { attachVerifiedCitations, checkCitations, inlineCitationIds, stripUnknownCitations } from './citations.js'
import { executeTool, TOOL_SPECS, ToolContext } from './tools.js'

export interface AgentOptions {
  llm: LlmProvider
  embedder: Embedder
  documents: StoredDocument[]
  question: string
  history?: ChatMessage[]
  docId?: string
  maxSteps: number
  contextBudgetTokens: number
}

/** Caps parallel tool calls within one model turn. */
const MAX_CALLS_PER_STEP = 4
const ANSWER_MAX_TOKENS = 1_200

export async function runAgent(options: AgentOptions): Promise<ChatResponse & { context: PackedContext }> {
  const startedAt = performance.now()
  const run = new AgentRun(options)
  const query = await run.rewriteQuery()
  await run.gatherEvidence(query)
  const { answer, context, audit, citations } = await run.answer(query)

  const contextIds = new Set(context.citationIds)
  const citedIds = new Set(citations.map((citation) => citation.id))
  const trace: ExecutionTrace = {
    requestId: randomUUID(),
    provider: options.llm.name,
    model: options.llm.model,
    embeddingModel: options.embedder.id,
    originalQuery: options.question,
    rewrittenQuery: query,
    steps: run.steps,
    stopReason: run.stopReason,
    toolCalls: run.toolCalls,
    chunks: [...run.tools.evidence.values()].map(({ chunk, source, scores }) => {
      const citationId = run.tools.registry.register(chunk)
      const { chunkId, docId, filename, section, page, chunkIndex, charRange, text } = chunk
      return {
        citationId, chunkId, docId, filename, section, page, chunkIndex, charRange, source, scores,
        inContext: contextIds.has(citationId),
        cited: citedIds.has(citationId),
        preview: text.replace(/\s+/g, ' ').slice(0, 240),
      }
    }),
    context: {
      budgetTokens: context.budgetTokens,
      usedTokens: context.usedTokens,
      droppedChunks: context.droppedChunks,
    },
    citationAudit: audit,
    llmCalls: run.llmCalls,
    usage: run.llmCalls.reduce<TokenUsage>((sum, call) => addUsage(sum, call.usage), ZERO_USAGE),
    durationMs: Math.round(performance.now() - startedAt),
  }
  return {
    answer: answer.answer,
    citations,
    confidence: answer.confidence,
    abstained: answer.abstained,
    reasoningSummary: answer.reasoningSummary,
    trace,
    context,
  }
}

class AgentRun {
  readonly tools: ToolContext
  readonly toolCalls: ToolCallTrace[] = []
  readonly llmCalls: LlmCallTrace[] = []
  steps = 0
  stopReason: ExecutionTrace['stopReason'] = 'max_steps'

  constructor(private readonly options: AgentOptions) {
    this.tools = new ToolContext(options.documents, options.embedder, options.docId)
  }

  private async track<T extends { usage: TokenUsage }>(
    purpose: LlmCallTrace['purpose'],
    promptVersion: string,
    call: () => Promise<T>,
  ): Promise<T> {
    const startedAt = performance.now()
    const result = await call()
    this.llmCalls.push({
      purpose, promptVersion, usage: result.usage, durationMs: Math.round(performance.now() - startedAt),
    })
    return result
  }

  async rewriteQuery(): Promise<string> {
    const { question, history = [], llm } = this.options
    // A first message has nothing to resolve, so it skips the extra LLM call.
    if (history.length === 0) return question
    const { value } = await this.track('query_rewrite', PROMPT_VERSIONS.queryRewrite, () =>
      generateStructured(llm, {
        name: 'query_rewrite',
        schema: QueryRewriteSchema,
        messages: queryRewritePrompt.build({ question, history }),
        maxTokens: 200,
      }),
    )
    return value.standaloneQuery
  }

  /** Bounded tool-calling loop: the model decides what to look up, and the step limit guarantees it ends. */
  async gatherEvidence(query: string): Promise<void> {
    const { llm, maxSteps } = this.options
    const messages: LlmMessage[] = toolPlannerPrompt.build({ query, maxSteps })
    const seen = new Set<string>()

    while (this.steps < maxSteps) {
      const reply: ChatResult = await this.track('tool_planning', PROMPT_VERSIONS.toolPlanner, () =>
        llm.chat({
          messages,
          tools: TOOL_SPECS,
          toolChoice: this.steps === 0 ? 'required' : 'auto',
          temperature: 0,
          maxTokens: 400,
        }),
      )
      if (reply.toolCalls.length === 0) {
        this.stopReason = this.steps === 0 ? 'no_tool_calls' : 'model_finished'
        break
      }
      this.steps++
      messages.push({ role: 'assistant', content: reply.content, toolCalls: reply.toolCalls })
      for (const [index, call] of reply.toolCalls.entries()) {
        const signature = `${call.name}:${JSON.stringify(call.arguments)}`
        let content: string
        if (index >= MAX_CALLS_PER_STEP) content = 'ERROR: Too many calls in one round. This one was skipped.'
        else if (seen.has(signature)) content = 'ERROR: You already made this exact call. Try different arguments or reply DONE.'
        else content = await this.runTool(call.name, call.arguments, 'model')
        seen.add(signature)
        // Every tool call needs a reply, or OpenAI-style APIs reject the next request.
        messages.push({ role: 'tool', toolCallId: call.id, toolName: call.name, content })
      }
    }

    // Small models sometimes answer without searching. Search for them, and label it honestly in the trace.
    if (this.tools.searches.length === 0) {
      await this.runTool('search_documents', { query: query.slice(0, 500), topK: 6 }, 'orchestrator')
    }
  }

  private async runTool(name: string, rawArgs: unknown, initiator: ToolCallTrace['initiator']): Promise<string> {
    const startedAt = performance.now()
    const outcome = await executeTool(name, rawArgs, this.tools)
    this.toolCalls.push({
      step: this.steps,
      tool: name,
      args: outcome.args,
      initiator,
      ok: outcome.ok,
      durationMs: Math.round((performance.now() - startedAt) * 10) / 10,
      resultSummary: outcome.summary,
      ...(!outcome.ok && { error: outcome.summary }),
    })
    return outcome.content
  }

  /** Round-robin across searches, so a multi-part question keeps the top hits of every part. */
  private rankedEvidence(): Chunk[] {
    const { evidence, searches } = this.tools
    const ordered: string[] = []
    const depth = Math.max(0, ...searches.map((ids) => ids.length))
    for (let rank = 0; rank < depth; rank++) {
      for (const ids of searches) if (ids[rank]) ordered.push(ids[rank]!)
    }
    // Neighbors were asked for explicitly, so they go right after the top hit of each search.
    const neighbors = [...evidence.values()].filter((e) => e.source === 'neighbor').map((e) => e.chunk.chunkId)
    ordered.splice(searches.length, 0, ...neighbors)
    return [...new Set(ordered)].map((id) => evidence.get(id)!.chunk)
  }

  async answer(query: string) {
    const { llm, contextBudgetTokens } = this.options
    const context = buildContext(this.rankedEvidence(), this.tools.registry, contextBudgetTokens)
    const messages = groundedQAPrompt.build({ question: query, context: context.text })
    const generate = (purpose: 'grounded_answer' | 'answer_repair', version: string, input: LlmMessage[]) =>
      this.track(purpose, version, () =>
        generateStructured(llm, {
          name: 'grounded_answer',
          schema: GroundedAnswerSchema,
          messages: input,
          maxTokens: ANSWER_MAX_TOKENS,
        }),
      ).then((result) => result.value)

    let answer = await generate('grounded_answer', PROMPT_VERSIONS.groundedQA, messages)
    let check = checkCitations(answer, this.tools.registry, context.citationIds)
    const audit = {
      emitted: check.emitted.length,
      valid: check.valid.length,
      issues: check.issues,
      repaired: false,
      withheld: false,
      uncited: !answer.abstained && inlineCitationIds(answer.answer).length === 0,
    }
    // The audit above describes the raw draft. From here on, work with the completed one.
    const complete = (draft: GroundedAnswer) =>
      attachVerifiedCitations(draft, this.tools.registry, context.citationIds)
    answer = complete(answer)
    check = checkCitations(answer, this.tools.registry, context.citationIds)

    if (check.issues.length > 0) {
      const repaired = complete(await generate('answer_repair', PROMPT_VERSIONS.answerRepair, [
        ...messages,
        { role: 'assistant', content: JSON.stringify(answer) },
        ...answerRepairPrompt.build({ issues: check.issues, allowedIds: context.citationIds }),
      ]))
      const recheck = checkCitations(repaired, this.tools.registry, context.citationIds)
      // Never trade verified citations for fewer complaints, unless the model now declines to answer.
      const keepsEvidence = repaired.abstained || recheck.valid.length >= check.valid.length
      if (recheck.issues.length < check.issues.length && keepsEvidence) {
        answer = repaired
        check = recheck
        audit.repaired = true
      }
    }

    // Final guardrail: an answer without a single verified quote is not shown as fact.
    if (!answer.abstained && check.valid.length === 0) {
      answer = withheldAnswer(answer)
      audit.withheld = true
      check = checkCitations(answer, this.tools.registry, context.citationIds)
    }
    const citations = check.citations
    return {
      context,
      audit,
      citations,
      answer: {
        ...answer,
        answer: stripUnknownCitations(answer.answer, citations.map((citation) => citation.id)),
        confidence: answer.abstained ? 0 : answer.confidence,
      },
    }
  }
}

function withheldAnswer(original: GroundedAnswer): GroundedAnswer {
  return {
    ...original,
    abstained: true,
    citations: [],
    confidence: 0,
    answer: 'I could not find a passage in the documents that verifiably supports an answer to this question.',
    reasoningSummary: 'A draft answer was withheld because none of its citations could be verified against the sources.',
  }
}
