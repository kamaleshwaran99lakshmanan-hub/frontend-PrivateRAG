import { answerRepairPrompt, groundedQAPrompt } from './groundedQA.js'
import { queryRewritePrompt } from './queryRewrite.js'
import { promptRef } from './template.js'
import { toolPlannerPrompt } from './toolPlanner.js'

export const PROMPT_VERSIONS = {
  queryRewrite: promptRef(queryRewritePrompt),
  toolPlanner: promptRef(toolPlannerPrompt),
  groundedQA: promptRef(groundedQAPrompt),
  answerRepair: promptRef(answerRepairPrompt),
}
export { answerRepairPrompt, groundedQAPrompt, queryRewritePrompt, toolPlannerPrompt }
