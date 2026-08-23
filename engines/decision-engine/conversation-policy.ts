import type {
  AssistantDecisionResponse,
  DecisionConversationMessage,
  DestructiveIntentState
} from "@/domain/decision-assistant";
import type { DecisionProposal } from "@/domain/decision";

const destructivePattern = /删除|移除|去掉|清除|\bremove\b|\bdelete\b/i;
const displayCodePattern = /\b[A-Z]+[1-9][0-9]*\b/i;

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
  const infeasible = proposal.issues.filter((issue) => issue.kind === "infeasible");
  const blockedWithoutGoal = infeasible.some((issue) => issue.issueId === "no-goal-satisfying-option");
  const specificReasons = [...new Set(
    infeasible
      .filter((issue) => issue.issueId !== "no-goal-satisfying-option")
      .map((issue) => issue.message.trim())
      .filter(Boolean)
  )];
  if (!blockedWithoutGoal && specificReasons.length === 0) return undefined;
  const primaryGoalLabels = [...new Set(
    proposal.groundedGoalSet?.planningCoverage
      .filter((coverage) => coverage.priority === "primary")
      .map((coverage) => coverage.label.trim())
      .filter(Boolean) ?? []
  )];
  const goals = primaryGoalLabels.length > 0 ? `主要目标：${primaryGoalLabels.join("、")}。` : "";
  const reasonText = specificReasons.length > 0 ? `原因：${specificReasons.join("；")}。` : "";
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
  response: AssistantDecisionResponse;
}): DestructiveIntentState | undefined {
  const intent = input.response.type === "intent" ? input.response.intent : input.response.type === "clarification" ? input.response.intentDraft : undefined;
  const responseRequestsRemove = intent?.mode === "remove";
  const currentDestructive = destructivePattern.test(input.userMessage);
  const currentCode = input.userMessage.toLocaleUpperCase().match(displayCodePattern)?.[0];
  const referencedCode = responseRequestsRemove ? intent.referencedDisplayCodes[0] : undefined;

  if (currentDestructive) {
    return {
      operation: "remove",
      sourceUserTurnId: input.userTurnId,
      sourceUserMessage: input.userMessage,
      targetPendingConfirmation: !(currentCode ?? referencedCode),
      confirmedTargetCode: currentCode ?? referencedCode,
      confirmedByUserTurnId: currentCode ?? referencedCode ? input.userTurnId : undefined
    };
  }
  if (input.previous?.targetPendingConfirmation && currentCode && responseRequestsRemove && referencedCode === currentCode) {
    return { ...input.previous, targetPendingConfirmation: false, confirmedTargetCode: currentCode, confirmedByUserTurnId: input.userTurnId };
  }
  if (responseRequestsRemove && !input.previous) return undefined;
  return input.previous;
}

export function hasConfirmedDestructiveIntent(response: AssistantDecisionResponse, state?: DestructiveIntentState) {
  if (response.type !== "intent" || response.intent.mode !== "remove") return true;
  const target = response.intent.referencedDisplayCodes[0];
  return Boolean(target && state && !state.targetPendingConfirmation && state.confirmedTargetCode === target);
}
