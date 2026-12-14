import type {
  AssistantDecisionResponse,
  DecisionAssistantRequestEnvelope,
  DecisionIntent,
  DestructiveIntentState
} from "@/domain/decision-assistant";
import type { DecisionProposal, DecisionRequestEnvelope, GroundedGoalSet } from "@/domain/decision";
import { DeterministicDecisionPlanner } from "./local-provider";
import type { DecisionLanguageInterpreter } from "./language-interpreter";
import { routeLocalConversationTurn, type AssistantLayoutChangeRecord, type LocalCandidateConversationSummary } from "./conversation-router";
import { hasConfirmedDestructiveIntent, noRemovalAnswer, removalMention, updateDestructiveIntentState } from "./conversation-policy";
import { decisionScoreDeltas } from "./metric-evaluation";
import type { DecisionFeasibility } from "./goal-grounder";
import { DecisionPlanningStageError } from "./generalized-planner";
import type { AgentAssistantTurn } from "./agent-core/agent-assistant-turn";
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

/**
 * When a non-executable intent is understood but the pre-planning check finds
 * no actionable strategy, the provider's optimistic acknowledgement must not
 * stand alone. Return a local deterministic answer with the concrete
 * feasibility reasons and the next step instead.
 */
function notActionablePlanningAnswer(input: {
  response: Extract<AssistantDecisionResponse, { type: "intent" }>;
  goalSet: GroundedGoalSet;
  feasibility: DecisionFeasibility;
  locale: "zh" | "en";
}): AssistantDecisionResponse {
  const { goalSet, feasibility, locale } = input;
  const zh = locale === "zh";
  const goalLabels = [...new Set(
    goalSet.planningCoverage
      .filter((coverage) => coverage.priority === "primary" && coverage.label.trim())
      .map((coverage) => coverage.label.trim())
  )];
  const goals = goalLabels.length > 0
    ? zh ? `我理解你想改善：${goalLabels.join("、")}。` : `I understand you want to improve: ${goalLabels.join(", ")}. `
    : "";
  const reasons = feasibility.issues.map((issue) => issue.trim()).filter(Boolean);
  const reasonText = reasons.length > 0
    ? zh ? `但当前无法形成可执行方案：${reasons.join("；")}。` : `However, no executable plan can be formed: ${reasons.join("; ")}. `
    : zh ? "但当前布局约束下没有可安全执行的调整。 " : "However, no safe adjustment is possible under the current constraints. ";
  const alternativeText = feasibility.alternatives.length > 0
    ? zh ? `${feasibility.alternatives.join(" ")}` : `${feasibility.alternatives.join(" ")}`
    : "";
  const nextStep = zh
    ? "请说明你想优先改善的区域，或换一种目标表述，我会重新评估并给出方案。"
    : "Name the region you want to improve first, or rephrase the goal, and I will re-evaluate and produce a plan.";
  return {
    type: "answer",
    message: `${goals}${reasonText}${alternativeText}${nextStep}`.slice(0, 1000),
    evidenceRefs: [],
    claims: []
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
    agent?: AgentAssistantTurn;
    previousDestructiveIntentState?: DestructiveIntentState;
    activeCandidate?: LocalCandidateConversationSummary;
    lastLayoutChange?: AssistantLayoutChangeRecord;
    getCurrentIdentity: () => DecisionAssistantRequestIdentity | undefined;
  }): Promise<DecisionAssistantSessionResult> {
    const baseline = identityFrom(input.assistantRequest);
    const fastPath = input.agent ? undefined : routeLocalConversationTurn({ message: input.assistantRequest.message, semanticContext: input.assistantRequest.semanticContext, activeCandidate: input.activeCandidate, contextFingerprint: input.assistantRequest.contextFingerprint, lastLayoutChange: input.lastLayoutChange });
    const routed = input.agent ? await input.agent.route(this.interpreter, input) : undefined;
    let responseSource = routed?.responseSource ?? (fastPath?.resolved ? "local_deterministic" as const : "provider" as const);
    let response = routed?.response ?? (fastPath?.resolved
      ? fastPath.response
      : await this.interpreter.interpret(input.assistantRequest, input.plannerRequest.signal));
    if (!sameIdentity(baseline, input.getCurrentIdentity())) throw new DecisionAssistantStaleError();

    const destructiveIntentState = updateDestructiveIntentState({
      previous: input.previousDestructiveIntentState,
      userTurnId: input.userTurnId,
      userMessage: input.assistantRequest.message,
      selectedCode: input.assistantRequest.semanticContext.selection?.displayCode,
      response
    });
    if (response.type === "intent" && response.intent.mode === "remove" && !hasConfirmedDestructiveIntent(response, destructiveIntentState)) {
      const mention = removalMention(input.assistantRequest.message);
      response = mention === "prohibited" || mention === "question"
        ? noRemovalAnswer(input.assistantRequest.semanticContext.locale === "zh")
        : destructiveClarification(response);
      responseSource = "local_deterministic";
    }
    if (input.agent) {
      const validated = await input.agent.resolve(input.assistantRequest, response);
      if (validated.type !== response.type) responseSource = "local_deterministic";
      response = validated;
    }
    if (response.type !== "intent") return { response, responseSource, destructiveIntentState };
    if (!response.executableRequested || response.assumptions.some((assumption) => assumption.requiresConfirmation)) {
      let preparation;
      try {
        preparation = input.agent
          ? (await input.agent.execute("feasibility", response.intent, input.assistantRequest.message, destructiveIntentState)).preparation
          : await this.planner.prepare(input.plannerRequest.input.context, response.intent, input.assistantRequest.message);
      } catch (error) {
        const stage = error instanceof DecisionPlanningStageError ? error.stage : "grounding";
        throw runtimeError(stage, `runtime_${stage}`, baseline, { cause: error });
      }
      const primaryCoverage = preparation.goalSet.planningCoverage.filter((item) => item.priority === "primary");
      const actionablePrimary = primaryCoverage.filter((item) => item.support === "drives-planning");
      const actionable = preparation.feasibility.feasible && (primaryCoverage.length === 0 || actionablePrimary.length > 0);
      if (!actionable) {
        return {
          response: notActionablePlanningAnswer({
            response,
            goalSet: preparation.goalSet,
            feasibility: preparation.feasibility,
            locale: input.assistantRequest.semanticContext.locale
          }),
          responseSource: "local_deterministic" as const,
          destructiveIntentState
        };
      }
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
      if (input.agent) {
        const result = await input.agent.execute("planning", response.intent, input.assistantRequest.message, destructiveIntentState);
        if (!result.proposal) return {
          response: notActionablePlanningAnswer({
            response, goalSet: result.preparation.goalSet, feasibility: result.preparation.feasibility,
            locale: input.assistantRequest.semanticContext.locale
          }),
          responseSource: "local_deterministic", destructiveIntentState
        };
        proposal = result.proposal;
      } else {
        proposal = await this.planner.generate(input.plannerRequest, response.intent, input.assistantRequest.message);
      }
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
