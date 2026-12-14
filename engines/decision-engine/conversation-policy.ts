import type {
  AssistantDecisionResponse,
  DecisionConversationMessage,
  DestructiveIntentState
} from "@/domain/decision-assistant";
import type { DecisionProposal } from "@/domain/decision";

const destructivePattern = /删除|移除|去掉|清除|\bremove\b|\bdelete\b/i;
const displayCodePattern = /\b[A-Z]+[1-9][0-9]*\b/i;

/** Mentioning an operation is not consent to propose it. Shared by both interpreters' confirmation path. */
export function removalMention(message: string) {
  if (!destructivePattern.test(message)) return "none";
  const compact = message.replace(/\s+/g, "");
  if (/(?:不|没|别|禁止|避免|无需|拒绝|取消|停止|防止|勿|严禁)[^，。！？,;；]*(?:删除|移除|去掉|清除)/.test(compact)
    || /\b(?:not|never|avoid|without|no|don['’]t|can['’]t|cannot|mustn['’]t)\b[^,.!?;]*\b(?:remove|delete)\b/i.test(message)) return "prohibited";
  if (/如果|假如|假设|要是|是否|为什么|怎么|能否|可否|会不会|会怎样|会如何|会有什么|吗[。！!]?$|[?？]/.test(compact)
    || /\b(?:if|would|could|should|why|how|what)\b/i.test(message)) return "question";
  return "requested";
}

export function noRemovalAnswer(zh: boolean): AssistantDecisionResponse {
  return {
    type: "answer", claims: [], evidenceRefs: [],
    message: zh ? "未生成删除建议，当前布局保持不变。" : "No removal was proposed. The layout is unchanged."
  };
}

export function appendConversationExchange(
  history: DecisionConversationMessage[],
  user: DecisionConversationMessage,
  assistant: DecisionConversationMessage
) {
  const bounded = [...history, user, assistant]
    .map((message) => ({ ...message, content: message.content.slice(0, 1000) }))
    .slice(-12);
  while (bounded.reduce((total, message) => total + message.content.length, 0) > 6000) bounded.shift();
  return bounded;
}

export function plannerOutcomeConversationSummary(proposal: DecisionProposal) {
  if (proposal.operations.length > 0) return undefined;
  // A zero-operation proposal must never leave the conversation with only the
  // provider's optimistic acknowledgement: always state the local outcome and
  // the concrete reasons (infeasible, constraint, or clarification).
  const specificReasons = [...new Set(
    proposal.issues
      .filter((issue) => issue.issueId !== "no-goal-satisfying-option")
      .map((issue) => issue.message.trim())
      .filter(Boolean)
  )];
  const primaryGoalLabels = [...new Set(
    proposal.groundedGoalSet?.planningCoverage
      .filter((coverage) => coverage.priority === "primary")
      .map((coverage) => coverage.label.trim())
      .filter(Boolean) ?? []
  )];
  const goals = primaryGoalLabels.length > 0 ? `主要目标：${primaryGoalLabels.join("、")}。` : "";
  const reasonText = specificReasons.length > 0 ? `原因：${specificReasons.join("；")}。` : "当前约束下没有找到可安全执行的调整。";
  // When no region was named and the data-driven weak band was explored, say
  // so instead of leaving the failure generic; then invite the user to name a
  // preferred region as the concrete next step.
  const exploredWeakRegion = !proposal.requestBaseline?.targetRegion && proposal.intentTargetAggregate
    ? `已优先考察${proposal.intentTargetAggregate.label}。`
    : "";
  const regionHint = !proposal.requestBaseline?.targetRegion
    && !proposal.issues.some((issue) => issue.kind === "clarification" || issue.kind === "region_unavailable")
    ? "如果你有偏好的区域，也可以先说明最想改善的区域，我会优先在该区域寻找方案。"
    : "";
  return `本地规划结果：当前目标尚未形成可执行方案。${exploredWeakRegion}${reasonText}${goals}${regionHint}`.slice(0, 1000);
}

export function updateDestructiveIntentState(input: {
  previous?: DestructiveIntentState;
  userTurnId: string;
  userMessage: string;
  selectedCode?: string;
  response: AssistantDecisionResponse;
}): DestructiveIntentState | undefined {
  const intent = input.response.type === "intent" ? input.response.intent : input.response.type === "clarification" ? input.response.intentDraft : undefined;
  const responseRequestsRemove = intent?.mode === "remove";
  const mention = removalMention(input.userMessage);
  const currentCode = input.userMessage.toLocaleUpperCase().match(displayCodePattern)?.[0];
  const referencedCode = responseRequestsRemove ? intent.referencedDisplayCodes[0] : undefined;

  if (mention === "requested") {
    const target = currentCode ?? (referencedCode === input.selectedCode ? referencedCode : undefined);
    return {
      operation: "remove",
      sourceUserTurnId: input.userTurnId,
      sourceUserMessage: input.userMessage,
      targetPendingConfirmation: !target,
      confirmedTargetCode: target,
      confirmedByUserTurnId: target ? input.userTurnId : undefined
    };
  }
  if (input.previous?.targetPendingConfirmation && currentCode && responseRequestsRemove && referencedCode === currentCode
    && /^(?:就是|是|确认|选)?\s*[A-Z]+[1-9]\d*[。.!！]?$/i.test(input.userMessage.trim())) {
    return { ...input.previous, targetPendingConfirmation: false, confirmedTargetCode: currentCode, confirmedByUserTurnId: input.userTurnId };
  }
  // A read-only aside can keep an unanswered question, never a prior confirmation.
  if (input.previous?.targetPendingConfirmation && mention === "none" && !currentCode
    && (input.response.type === "answer" || intent?.mode === "analyze")
    && !/取消|算了|不用了|停止|放弃|cancel|stop|never mind/i.test(input.userMessage)) return input.previous;
  return undefined;
}

export function hasConfirmedDestructiveIntent(response: AssistantDecisionResponse, state?: DestructiveIntentState) {
  if (response.type !== "intent" || response.intent.mode !== "remove") return true;
  const target = response.intent.referencedDisplayCodes[0];
  return Boolean(target && state && !state.targetPendingConfirmation && state.confirmedTargetCode === target);
}
