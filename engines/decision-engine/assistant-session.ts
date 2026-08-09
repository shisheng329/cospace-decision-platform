import type {
  AssistantDecisionResponse,
  DecisionAssistantRequestEnvelope,
  DecisionIntent,
  DestructiveIntentState
} from "@/domain/decision-assistant";
import type { DecisionProposal, DecisionRequestEnvelope } from "@/domain/decision";
import { DeterministicDecisionPlanner } from "./local-provider";
import type { DecisionLanguageInterpreter } from "./language-interpreter";
import { buildCapabilityAnswer, isCapabilityQuestion } from "./semantic-context";
import { hasConfirmedDestructiveIntent, updateDestructiveIntentState } from "./conversation-policy";

export type DecisionAssistantRequestIdentity = Pick<DecisionAssistantRequestEnvelope, "projectId" | "designId" | "workingRevisionId" | "contextFingerprint" | "requestId">;

export type DecisionAssistantSessionResult = {
  response: AssistantDecisionResponse;
  proposal?: DecisionProposal;
  retainedIntent?: DecisionIntent;
  destructiveIntentState?: DestructiveIntentState;
};

export class DecisionAssistantStaleError extends Error {
  readonly code = "DECISION_ASSISTANT_STALE" as const;
  constructor() {
    super("方案已更新，请重新生成建议。");
    this.name = "DecisionAssistantStaleError";
  }
}

function identityFrom(request: DecisionAssistantRequestEnvelope): DecisionAssistantRequestIdentity {
  return {
    projectId: request.projectId,
    designId: request.designId,
    workingRevisionId: request.workingRevisionId,
    contextFingerprint: request.contextFingerprint,
    requestId: request.requestId
  };
}

function sameIdentity(left: DecisionAssistantRequestIdentity, right: DecisionAssistantRequestIdentity | undefined) {
  return Boolean(right
    && left.projectId === right.projectId
    && left.designId === right.designId
    && left.workingRevisionId === right.workingRevisionId
    && left.contextFingerprint === right.contextFingerprint
    && left.requestId === right.requestId);
}

function destructiveClarification(response: Extract<AssistantDecisionResponse, { type: "intent" }>): AssistantDecisionResponse {
  return {
    type: "clarification",
    message: "请明确并确认要删除的正式对象代号。",
    missingFields: ["confirmedTargetDisplayCode"],
    assumptions: response.assumptions,
    intentDraft: response.intent
  };
}

export class DecisionAssistantSession {
  constructor(
    private readonly interpreter: DecisionLanguageInterpreter,
    private readonly planner = new DeterministicDecisionPlanner()
  ) {}

  async interpretAndMaybePlan(input: {
    assistantRequest: DecisionAssistantRequestEnvelope;
    plannerRequest: DecisionRequestEnvelope;
    userTurnId: string;
    previousDestructiveIntentState?: DestructiveIntentState;
    getCurrentIdentity: () => DecisionAssistantRequestIdentity | undefined;
  }): Promise<DecisionAssistantSessionResult> {
    const baseline = identityFrom(input.assistantRequest);
    const response = isCapabilityQuestion(input.assistantRequest.message)
      ? buildCapabilityAnswer(input.assistantRequest.semanticContext)
      : await this.interpreter.interpret(input.assistantRequest, input.plannerRequest.signal);
    if (!sameIdentity(baseline, input.getCurrentIdentity())) throw new DecisionAssistantStaleError();

    const destructiveIntentState = updateDestructiveIntentState({
      previous: input.previousDestructiveIntentState,
      userTurnId: input.userTurnId,
      userMessage: input.assistantRequest.message,
      response
    });
    if (response.type !== "intent") return { response, destructiveIntentState };
    if (response.intent.mode === "remove" && !hasConfirmedDestructiveIntent(response, destructiveIntentState)) {
      return { response: destructiveClarification(response), destructiveIntentState };
    }
    if (!response.executableRequested || response.assumptions.some((assumption) => assumption.requiresConfirmation)) {
      return { response, retainedIntent: response.intent, destructiveIntentState };
    }
    const proposal = await this.planner.generate(input.plannerRequest, response.intent, input.assistantRequest.message);
    if (!sameIdentity(baseline, input.getCurrentIdentity())) throw new DecisionAssistantStaleError();
    return { response, proposal, destructiveIntentState };
  }

  async planRetainedIntent(input: {
    intent: DecisionIntent;
    sourceRequirement: string;
    plannerRequest: DecisionRequestEnvelope;
    baseline: DecisionAssistantRequestIdentity;
    getCurrentIdentity: () => DecisionAssistantRequestIdentity | undefined;
  }) {
    if (!sameIdentity(input.baseline, input.getCurrentIdentity())) throw new DecisionAssistantStaleError();
    const proposal = await this.planner.generate(input.plannerRequest, input.intent, input.sourceRequirement);
    if (!sameIdentity(input.baseline, input.getCurrentIdentity())) throw new DecisionAssistantStaleError();
    return proposal;
  }
}

export function decisionEvaluationDeltas(current: DecisionRequestEnvelope["input"]["context"], projected: DecisionRequestEnvelope["input"]["context"]) {
  const deltas: Record<string, number | null> = {};
  const difference = (before: number | null | undefined, after: number | null | undefined) => before !== null && before !== undefined && after !== null && after !== undefined ? after - before : null;
  deltas.overall = difference(current.evaluation?.overallScore, projected.evaluation?.overallScore);
  const currentDimensions = new Map((current.evaluation?.dimensions ?? []).map((item) => [item.dimensionId, item]));
  for (const dimension of projected.evaluation?.dimensions ?? []) {
    const before = currentDimensions.get(dimension.dimensionId);
    deltas[dimension.dimensionId] = difference(before?.score, dimension.score);
    const currentIndicators = new Map((before?.indicators ?? []).map((item) => [item.indicatorId, item.score]));
    for (const indicator of dimension.indicators) deltas[indicator.indicatorId] = difference(currentIndicators.get(indicator.indicatorId), indicator.score);
  }
  return deltas;
}
