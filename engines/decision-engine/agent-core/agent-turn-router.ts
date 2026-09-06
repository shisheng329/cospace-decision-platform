import type {
  AgentGoalSetVersion,
  AgentSession,
  AgentTransitionKind,
  AgentTransitionProposal
} from "@/domain/agent-core";
import type {
  AssistantDecisionResponse,
  AssistantTurnIntent,
  DecisionAssistantRequestEnvelope
} from "@/domain/decision-assistant";
import {
  routeLocalConversationTurn,
  type AssistantLayoutChangeRecord,
  type LocalCandidateConversationSummary
} from "../conversation-router";
import type { DecisionLanguageInterpreter } from "../language-interpreter";

export type AgentTurnRouterResult = {
  response: AssistantDecisionResponse;
  responseSource: "local_deterministic" | "provider";
  turnIntent?: AssistantTurnIntent;
  transitionProposal?: AgentTransitionProposal;
};

/**
 * Agent-specific routing identity. This intentionally extends the P2.4
 * request identity (projectId/designId/workingRevisionId/contextFingerprint/
 * requestId) with the P3 AgentSession identity (sessionId/actorId) and the
 * per-turn token (turnId), so an in-flight route becomes stale when the
 * active Agent session or turn changes, not only when the request changes.
 */
export type AgentTurnRouteIdentity = {
  sessionId: string;
  actorId: string;
  projectId: string;
  designId?: string;
  turnId: string;
  requestId: string;
  workingRevisionId: string;
  contextFingerprint: string;
};

export type AgentTurnRouterInput = {
  session: AgentSession;
  assistantRequest: DecisionAssistantRequestEnvelope;
  signal: AbortSignal;
  currentGoalSetVersion?: AgentGoalSetVersion;
  activeCandidate?: LocalCandidateConversationSummary;
  lastLayoutChange?: AssistantLayoutChangeRecord;
  getCurrentIdentity: () => AgentTurnRouteIdentity | undefined;
};

export class AgentTurnStaleError extends Error {
  readonly code = "AGENT_TURN_STALE" as const;

  constructor(readonly reason: "scope" | "identity") {
    super("Agent session or design baseline changed; please retry.");
    this.name = "AgentTurnStaleError";
  }
}

function baselineIdentityFrom(session: AgentSession, request: DecisionAssistantRequestEnvelope): AgentTurnRouteIdentity {
  return {
    sessionId: session.sessionId,
    actorId: session.actorId,
    projectId: request.projectId,
    designId: request.designId,
    turnId: request.turnId,
    requestId: request.requestId,
    workingRevisionId: request.workingRevisionId,
    contextFingerprint: request.contextFingerprint
  };
}

function sameIdentity(
  left: AgentTurnRouteIdentity,
  right: AgentTurnRouteIdentity | undefined
): boolean {
  return Boolean(right
    && left.sessionId === right.sessionId
    && left.actorId === right.actorId
    && left.projectId === right.projectId
    && left.designId === right.designId
    && left.turnId === right.turnId
    && left.requestId === right.requestId
    && left.workingRevisionId === right.workingRevisionId
    && left.contextFingerprint === right.contextFingerprint);
}

function sessionMatchesRequest(session: AgentSession, request: DecisionAssistantRequestEnvelope): boolean {
  return session.projectId === request.projectId && session.designId === request.designId;
}

function normalized(value: string): string {
  return value.toLocaleLowerCase().replace(/\s+/g, "");
}

const exactCancelPattern = /^(取消|算了|不用了|停止|cancel|stop|never mind)[。.!！]?$/i;
const specificCancelPattern = /(取消|放弃|不做|不用|停止|算了).*(目标|方案|计划)/;
const bareContinuePattern = /^(继续|接着|continue)([。.!！])?$/i;
const explicitNewGoalPattern = /(新目标|换(一)?个目标|重新开始一个目标|开始一个新目标|startanewgoal|startnewgoal)/i;

function isCancelLifecycle(message: string, metricAliases: readonly string[]): boolean {
  if (exactCancelPattern.test(message.trim())) return true;
  if (specificCancelPattern.test(normalized(message))) return true;
  const normalizedMessage = normalized(message);
  // Metric-specific cancel requires a strong, unambiguous cancel verb. The
  // ambiguous markers 不用/不做 are intentionally excluded here because they
  // collide with suspension language ("先不用管"), which must remain refine.
  const hasCancelVerb = /取消|放弃|停止|算了|cancel|stop/.test(normalizedMessage);
  if (!hasCancelVerb) return false;
  return metricAliases.some((alias) => alias.length >= 2 && normalizedMessage.includes(alias));
}

function isContinueLifecycle(message: string): boolean {
  const value = normalized(message);
  if (bareContinuePattern.test(value)) return true;
  return /继续(刚才|之前|上一个|这个)/.test(value)
    || /接着(刚才|之前)/.test(value)
    || /continue(the)?(previous|last|this)/.test(value);
}

function isExplicitNewGoal(message: string): boolean {
  return explicitNewGoalPattern.test(normalized(message));
}

function makeProposal(
  transition: AgentTransitionKind,
  sourceTurnId: string,
  baselineRevisionId: string,
  baselineFingerprint: string
): AgentTransitionProposal {
  return { transition, sourceTurnId, baselineRevisionId, baselineFingerprint };
}

export type AgentTransitionDerivationInput = {
  message: string;
  response: AssistantDecisionResponse;
  turnIntent?: AssistantTurnIntent;
  hasActiveGoalSet: boolean;
  metricAliases?: readonly string[];
  sourceTurnId: string;
  baselineRevisionId: string;
  baselineFingerprint: string;
};

/**
 * Local deterministic lifecycle derivation. This only classifies the relation
 * between the turn and the current GoalSet; it never commits GoalSet state,
 * supersedes goals, or derives system_revalidate from user language.
 */
export function deriveAgentTransitionProposal(
  input: AgentTransitionDerivationInput
): AgentTransitionProposal | undefined {
  const { message, response, turnIntent, hasActiveGoalSet, metricAliases, sourceTurnId, baselineRevisionId, baselineFingerprint } = input;

  if (isCancelLifecycle(message, metricAliases ?? []) || turnIntent === "cancellation") {
    if (!hasActiveGoalSet) return undefined;
    return makeProposal("cancel", sourceTurnId, baselineRevisionId, baselineFingerprint);
  }
  if (isContinueLifecycle(message)) {
    if (!hasActiveGoalSet) return undefined;
    return makeProposal("continue", sourceTurnId, baselineRevisionId, baselineFingerprint);
  }
  if (isExplicitNewGoal(message)) {
    return makeProposal("new", sourceTurnId, baselineRevisionId, baselineFingerprint);
  }
  if (response.type === "answer" || response.type === "clarification") {
    return undefined;
  }
  if (response.intent.mode === "analyze") {
    return undefined;
  }
  return makeProposal(hasActiveGoalSet ? "refine" : "new", sourceTurnId, baselineRevisionId, baselineFingerprint);
}

export class AgentTurnRouter {
  constructor(private readonly interpreter: DecisionLanguageInterpreter) {}

  async route(input: AgentTurnRouterInput): Promise<AgentTurnRouterResult> {
    const { session, assistantRequest, signal, currentGoalSetVersion, activeCandidate, lastLayoutChange, getCurrentIdentity } = input;

    if (!sessionMatchesRequest(session, assistantRequest)) {
      throw new AgentTurnStaleError("scope");
    }
    const baseline = baselineIdentityFrom(session, assistantRequest);
    if (!sameIdentity(baseline, getCurrentIdentity())) {
      throw new AgentTurnStaleError("identity");
    }

    const fastPath = routeLocalConversationTurn({
      message: assistantRequest.message,
      semanticContext: assistantRequest.semanticContext,
      activeCandidate,
      contextFingerprint: assistantRequest.contextFingerprint,
      lastLayoutChange
    });

    let response: AssistantDecisionResponse;
    let responseSource: "local_deterministic" | "provider";
    let turnIntent: AssistantTurnIntent | undefined;
    if (fastPath.resolved) {
      response = fastPath.response;
      responseSource = "local_deterministic";
      turnIntent = fastPath.turnIntent;
    } else {
      response = await this.interpreter.interpret(assistantRequest, signal);
      responseSource = "provider";
    }

    if (!sameIdentity(baseline, getCurrentIdentity())) {
      throw new AgentTurnStaleError("identity");
    }

    const metricAliases = assistantRequest.semanticContext.metricCatalog.flatMap((metric) => [metric.metricId, metric.label, ...metric.aliases]);
    const transitionProposal = deriveAgentTransitionProposal({
      message: assistantRequest.message,
      response,
      turnIntent,
      hasActiveGoalSet: Boolean(currentGoalSetVersion),
      metricAliases,
      sourceTurnId: assistantRequest.turnId,
      baselineRevisionId: assistantRequest.workingRevisionId,
      baselineFingerprint: assistantRequest.contextFingerprint
    });

    if (!sameIdentity(baseline, getCurrentIdentity())) {
      throw new AgentTurnStaleError("identity");
    }

    return { response, responseSource, turnIntent, transitionProposal };
  }
}
