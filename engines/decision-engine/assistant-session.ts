import type {
  AssistantDecisionResponse,
  DecisionAssistantRequestEnvelope,
  DecisionIntent,
  DestructiveIntentState
} from "@/domain/decision-assistant";
import type { DecisionProposal, DecisionRequestEnvelope, GroundedGoalSet } from "@/domain/decision";
import { DeterministicDecisionPlanner } from "./local-provider";
import type { DecisionLanguageInterpreter } from "./language-interpreter";
import { routeLocalConversationTurn, type LocalCandidateConversationSummary } from "./conversation-router";
import { hasConfirmedDestructiveIntent, updateDestructiveIntentState } from "./conversation-policy";
import { decisionScoreDeltas } from "./metric-evaluation";
import type { DecisionFeasibility } from "./goal-grounder";
import { DecisionPlanningStageError } from "./generalized-planner";
import { runtimeError } from "./runtime-error";

export type DecisionAssistantRequestIdentity = Pick<DecisionAssistantRequestEnvelope, "projectId" | "designId" | "workingRevisionId" | "contextFingerprint" | "requestId">;

export type PlanningContinuation = {
  continuationId: string;
  intent: DecisionIntent;
  sourceRequirement: string;
  goalSet: GroundedGoalSet;
  feasibility: DecisionFeasibility;
  ctaLabel: string;
};

export type DecisionAssistantSessionResult = {
  response: AssistantDecisionResponse;
  responseSource: "local_deterministic" | "provider";
  proposal?: DecisionProposal;
  retainedIntent?: DecisionIntent;
  planningContinuation?: PlanningContinuation;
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
    activeCandidate?: LocalCandidateConversationSummary;
    getCurrentIdentity: () => DecisionAssistantRequestIdentity | undefined;
  }): Promise<DecisionAssistantSessionResult> {
    const baseline = identityFrom(input.assistantRequest);
    const fastPath = routeLocalConversationTurn({ message: input.assistantRequest.message, semanticContext: input.assistantRequest.semanticContext, activeCandidate: input.activeCandidate, contextFingerprint: input.assistantRequest.contextFingerprint });
    const responseSource = fastPath.resolved ? "local_deterministic" as const : "provider" as const;
    const response = fastPath.resolved
      ? fastPath.response
      : await this.interpreter.interpret(input.assistantRequest, input.plannerRequest.signal);
    if (!sameIdentity(baseline, input.getCurrentIdentity())) throw new DecisionAssistantStaleError();

    const destructiveIntentState = updateDestructiveIntentState({
      previous: input.previousDestructiveIntentState,
      userTurnId: input.userTurnId,
      userMessage: input.assistantRequest.message,
      response
    });
    if (response.type !== "intent") return { response, responseSource, destructiveIntentState };
    if (response.intent.mode === "remove" && !hasConfirmedDestructiveIntent(response, destructiveIntentState)) {
      return { response: destructiveClarification(response), responseSource, destructiveIntentState };
    }
    if (!response.executableRequested || response.assumptions.some((assumption) => assumption.requiresConfirmation)) {
      let preparation;
      try {
        preparation = await this.planner.prepare(input.plannerRequest.input.context, response.intent, input.assistantRequest.message);
      } catch (error) {
        const stage = error instanceof DecisionPlanningStageError ? error.stage : "grounding";
        throw runtimeError(stage, `runtime_${stage}`, baseline, { cause: error });
      }
      const primaryCoverage = preparation.goalSet.planningCoverage.filter((item) => item.priority === "primary");
      const actionablePrimary = primaryCoverage.filter((item) => item.support === "drives-planning");
      const actionable = preparation.feasibility.feasible && (primaryCoverage.length === 0 || actionablePrimary.length > 0);
      const partial = actionablePrimary.length > 0 && actionablePrimary.length < primaryCoverage.length;
      return {
        response,
        responseSource,
        retainedIntent: actionable ? response.intent : undefined,
        planningContinuation: actionable ? {
          continuationId: `planning-${preparation.goalSet.goalSetId}`,
          intent: response.intent,
          sourceRequirement: input.assistantRequest.message,
          goalSet: preparation.goalSet,
          feasibility: preparation.feasibility,
          ctaLabel: partial ? "为可调整目标生成方案" : "生成调整方案"
        } : undefined,
        destructiveIntentState
      };
    }
    let proposal: DecisionProposal;
    try {
      proposal = await this.planner.generate(input.plannerRequest, response.intent, input.assistantRequest.message);
    } catch (error) {
      const stage = error instanceof DecisionPlanningStageError ? error.stage : "planning";
      throw runtimeError(stage, `runtime_${stage}`, baseline, { cause: error });
    }
    if (!sameIdentity(baseline, input.getCurrentIdentity())) throw new DecisionAssistantStaleError();
    return { response, responseSource, proposal, destructiveIntentState };
  }

  async planRetainedIntent(input: {
    intent: DecisionIntent;
    sourceRequirement: string;
    plannerRequest: DecisionRequestEnvelope;
    baseline: DecisionAssistantRequestIdentity;
    getCurrentIdentity: () => DecisionAssistantRequestIdentity | undefined;
  }) {
    if (!sameIdentity(input.baseline, input.getCurrentIdentity())) throw new DecisionAssistantStaleError();
    let proposal: DecisionProposal;
    try {
      proposal = await this.planner.generate(input.plannerRequest, input.intent, input.sourceRequirement);
    } catch (error) {
      const stage = error instanceof DecisionPlanningStageError ? error.stage : "planning";
      throw runtimeError(stage, `runtime_${stage}`, input.baseline, { cause: error });
    }
    if (!sameIdentity(input.baseline, input.getCurrentIdentity())) throw new DecisionAssistantStaleError();
    return proposal;
  }

  async planContinuation(input: {
    continuation: PlanningContinuation;
    plannerRequest: DecisionRequestEnvelope;
    baseline: DecisionAssistantRequestIdentity;
    getCurrentIdentity: () => DecisionAssistantRequestIdentity | undefined;
  }) {
    if (!sameIdentity(input.baseline, input.getCurrentIdentity())) throw new DecisionAssistantStaleError();
    let proposal: DecisionProposal;
    try {
      const preparation = await this.planner.prepare(
        input.plannerRequest.input.context,
        input.continuation.intent,
        input.continuation.sourceRequirement
      );
      proposal = await this.planner.generate(input.plannerRequest, input.continuation.intent, input.continuation.sourceRequirement, preparation);
    } catch (error) {
      const stage = error instanceof DecisionPlanningStageError ? error.stage : "planning";
      throw runtimeError(stage, `runtime_${stage}`, input.baseline, { cause: error });
    }
    if (!sameIdentity(input.baseline, input.getCurrentIdentity())) throw new DecisionAssistantStaleError();
    return proposal;
  }
}

export function decisionEvaluationDeltas(current: DecisionRequestEnvelope["input"]["context"], projected: DecisionRequestEnvelope["input"]["context"]) {
  return decisionScoreDeltas(current, projected);
}
