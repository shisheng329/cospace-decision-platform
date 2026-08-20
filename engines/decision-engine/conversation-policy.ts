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
  const infeasibleIssue = proposal.issues.find((issue) => issue.issueId === "no-goal-satisfying-option")
    ?? proposal.issues.find((issue) => issue.kind === "infeasible");
  if (!infeasibleIssue) return undefined;
  const primaryGoalLabels = [...new Set(
    proposal.groundedGoalSet?.planningCoverage
      .filter((coverage) => coverage.priority === "primary")
      .map((coverage) => coverage.label.trim())
      .filter(Boolean) ?? []
  )];
  const goals = primaryGoalLabels.length > 0 ? `主要目标：${primaryGoalLabels.join("、")}。` : "";
  return `本地规划结果：${infeasibleIssue.message.trim()}${goals}`.slice(0, 1000);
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
