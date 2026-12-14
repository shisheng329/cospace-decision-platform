import type { AgentTurn } from "@/domain/agent-core";
import type { DecisionContextBundle, DecisionRequestEnvelope } from "@/domain/decision";
import type {
  AssistantDecisionResponse, DecisionAssistantRequestEnvelope, DecisionEvidenceCatalogItem, DecisionIntent, DestructiveIntentState
} from "@/domain/decision-assistant";
import { followUpEvidence } from "../conversation-router";
import type { DecisionLanguageInterpreter } from "../language-interpreter";
import { DecisionAssistantStaleError } from "../assistant-session";
import { DeterministicDecisionPlanner } from "../local-provider";
import { AgentActionPolicy, type AgentCandidateGateProjection } from "./agent-action-policy";
import type { AgentHostRuntime } from "./agent-host-runtime";
import { AgentOperationCoordinator } from "./agent-operation-coordinator";
import { AgentToolRegistry, snapshotFromBundle } from "./agent-tools";
import { AgentTurnRouter, type AgentTurnRouterInput } from "./agent-turn-router";

type TurnInput = {
  host: AgentHostRuntime;
  bundle: DecisionContextBundle;
  plannerRequest: DecisionRequestEnvelope;
  turnId: string;
  isCurrent: () => boolean;
  candidateGate?: () => AgentCandidateGateProjection;
};

const registry = new AgentToolRegistry();
const planner = new DeterministicDecisionPlanner();

function clarification(message: string): AssistantDecisionResponse {
  return { type: "clarification", message, missingFields: ["goal"], assumptions: [] };
}

/** One request, one host-owned session and one authoritative layout snapshot. */
export class AgentAssistantTurn {
  followUpEvidence: DecisionEvidenceCatalogItem[] = [];
  comparisonMetricId?: string;
  private constraintsOnly = false;
  private readonly session;
  private readonly baseline;
  private versionId?: string;
  // Request-local only. Do not copy a full turn into the event log or session repository.
  private readonly turn: AgentTurn;

  constructor(private readonly input: TurnInput) {
    const session = input.host.getSession();
    const { context, contextFingerprint } = input.bundle;
    if (!session || session.status !== "active" || session.projectId !== context.projectId || session.designId !== context.designId) {
      throw new DecisionAssistantStaleError();
    }
    this.session = session;
    this.baseline = {
      sessionId: session.sessionId, actorId: session.actorId, projectId: session.projectId, designId: session.designId,
      turnId: input.turnId, requestId: input.plannerRequest.requestId, workingRevisionId: context.workingRevisionId, contextFingerprint
    };
    this.versionId = input.host.getCurrent()?.versionId;
    this.turn = {
      turnId: input.turnId, sessionId: session.sessionId, userMessage: "",
      observedRevisionId: context.workingRevisionId, observedFingerprint: contextFingerprint,
      goalSetVersionBefore: this.versionId, operations: [], outcome: "failure"
    };
  }

  finish(outcome: AgentTurn["outcome"]) {
    if (!this.identity()) throw new DecisionAssistantStaleError();
    this.turn.goalSetVersionAfter = this.versionId;
    this.turn.outcome = outcome;
    return this.turn;
  }

  private current = () => this.input.host.getSession() === this.session && this.session.status === "active"
    && !this.input.plannerRequest.signal.aborted && this.input.isCurrent();

  private identity = () => this.current() && this.input.host.getCurrent()?.versionId === this.versionId ? this.baseline : undefined;

  async refresh() {
    if (!this.current()) throw new DecisionAssistantStaleError();
    const result = await this.input.host.revalidate({ ...this.input.bundle, isCurrent: this.current });
    const version = this.input.host.getCurrent();
    if (!this.current() || (result.status === "rejected" && (version?.baselineRevisionId !== this.baseline.workingRevisionId
      || version?.baselineFingerprint !== this.baseline.contextFingerprint))) throw new DecisionAssistantStaleError();
    this.versionId = version?.versionId;
  }

  async route(interpreter: DecisionLanguageInterpreter, input: Pick<AgentTurnRouterInput, "assistantRequest" | "activeCandidate" | "lastLayoutChange">) {
    await this.refresh();
    const host = this.input.host;
    this.turn.userMessage = input.assistantRequest.message;
    const router = new AgentTurnRouter(interpreter);
    const { assistantRequest } = input;
    const { semanticContext, workingRevisionId } = assistantRequest;
    const continuationIntent = host.planningIntent();
    const comparisonRevision = input.lastLayoutChange?.savedRevisionId ?? input.lastLayoutChange?.sourceRevisionId;
    const lastLayoutChange = comparisonRevision === workingRevisionId ? input.lastLayoutChange : undefined;
    this.followUpEvidence = followUpEvidence(semanticContext, continuationIntent, lastLayoutChange);
    const result = await router.route({
      assistantRequest: {
        ...assistantRequest,
        semanticContext: { ...semanticContext, evidenceCatalog: [...semanticContext.evidenceCatalog, ...this.followUpEvidence] }
      },
      activeCandidate: input.activeCandidate,
      lastLayoutChange,
      session: this.session,
      currentGoalSetVersion: host.getCurrent(),
      continuationIntent,
      signal: this.input.plannerRequest.signal,
      getCurrentIdentity: this.identity
    });
    this.turn.transition = result.transitionProposal;
    this.comparisonMetricId = result.comparisonMetricId;
    this.constraintsOnly = result.turnIntent === "refinement" && result.responseSource === "local_deterministic";
    return result;
  }

  async resolve(request: DecisionAssistantRequestEnvelope, response: AssistantDecisionResponse): Promise<AssistantDecisionResponse> {
    if (!this.identity()) throw new DecisionAssistantStaleError();
    const { host, bundle } = this.input;
    const zh = request.semanticContext.locale === "zh";
    const outcome = host.getMemory()?.listActive().filter(item => item.kind === "planning_outcome").at(-1);
    const why = /为什么.*(?:没有|没能|无法|不能).*(?:方案|建议)|why.*(?:no|couldn.t).*plan/i.test(request.message);
    if (why && outcome?.value && typeof outcome.value === "object" && "feasible" in outcome.value && !outcome.value.feasible) {
      // An explanation must never start a second plan, even if the interpreter suggests one.
      return response.type === "answer" ? response : {
        type: "answer", evidenceRefs: [], claims: [],
        message: zh ? "上一次规划没有找到满足当前目标和限制的可执行调整。可以放宽一项限制后再试。" : "No change met the current goals and constraints. Try relaxing one constraint."
      };
    }
    if (response.type === "intent" && response.intent.mode === "analyze") {
      await this.runTools("analysis", response.intent, request.message);
      return { type: "answer", message: response.message, claims: response.claims, evidenceRefs: response.evidenceRefs };
    }
    const result = await host.commitAssistantLifecycleTurn({
      ...bundle, turnId: request.turnId, requestId: request.requestId, message: request.message, response,
      metricAliases: request.semanticContext.metricCatalog.flatMap(metric => [metric.metricId, metric.label, ...metric.aliases]),
      isCurrent: this.current
    });
    if (!this.current() || result.status === "no_session") throw new DecisionAssistantStaleError();
    if (result.status === "clarification_required") return clarification(result.message);
    if (result.status === "rejected") {
      if (result.code === "cas_mismatch" || result.code === "baseline_mismatch") throw new DecisionAssistantStaleError();
      return clarification(zh ? "目标还不够明确，请说明要调整的指标、区域或对象。" : "Please specify the metric, area or object to adjust.");
    }
    this.versionId = host.getCurrent()?.versionId;
    if (result.status === "committed" && result.version.transition === "cancel") {
      return { type: "answer", message: zh ? "目标已取消，当前布局已保留。" : "Goal cancelled. The layout is unchanged.", claims: [], evidenceRefs: [] };
    }
    if (this.constraintsOnly && result.status === "committed" && result.version.transition === "refine") {
      return { type: "answer", message: response.message, claims: [], evidenceRefs: [] };
    }
    if (response.type !== "intent") return response;
    const intent = host.planningIntent();
    if (result.status === "no_transition" || !intent) {
      if (response.intent.mode === "optimize") return clarification(zh ? "请先指定一个要优化的目标。" : "Please specify a goal first.");
      return response;
    }
    // Keep this turn's explicit object/action. Only the host may supply accumulated goals and constraints.
    return {
      ...response,
      intent: {
        ...response.intent, goals: intent.goals,
        regionIds: intent.regionIds.length ? intent.regionIds : response.intent.regionIds,
        protectedDisplayCodes: intent.protectedDisplayCodes, forbiddenOperations: intent.forbiddenOperations,
        ...(intent.maxOverallScoreDecrease === undefined ? {} : { maxOverallScoreDecrease: intent.maxOverallScoreDecrease })
      }
    };
  }

  private async runTools(pipeline: "planning" | "feasibility" | "analysis", intent: DecisionIntent, sourceRequirement: string, state?: DestructiveIntentState) {
    const { host, bundle, plannerRequest } = this.input;
    const eventLog = host.getEventLog();
    if (!eventLog || !this.identity()) throw new DecisionAssistantStaleError();
    const { sessionId, actorId, projectId, designId } = this.session;
    const scope = { sessionId, actorId, projectId, designId };
    if (!this.turn.userMessage) this.turn.userMessage = sourceRequirement;
    const coordinator = new AgentOperationCoordinator({
      policy: new AgentActionPolicy(scope), registry, eventLog, planner,
      contextSource: { getCurrentSnapshot: async () => snapshotFromBundle(scope, bundle) }
    });
    const result = await coordinator.execute({
      pipeline, intent, sourceRequirement, plannerRequest, signal: plannerRequest.signal, scope,
      baseline: this.baseline, getCurrentIdentity: this.identity,
      onOperation: operation => this.turn.operations.push(operation),
      candidateGate: this.input.candidateGate?.(), destructiveConfirmation: { scope, state }, memory: host.getMemory()
    });
    if (!this.identity()) throw new DecisionAssistantStaleError();
    return result;
  }

  async execute(pipeline: "planning" | "feasibility", intent: DecisionIntent, sourceRequirement: string, state?: DestructiveIntentState) {
    const { host } = this.input;
    const result = await this.runTools(pipeline, intent, sourceRequirement, state);
    if (!result.preparation) throw new DecisionAssistantStaleError();
    if (result.proposal && this.versionId) host.recordProposalProvenance(result.proposal.proposalId);
    if (!result.preparation.feasibility.feasible) {
      host.getMemory()?.add({
        kind: "planning_outcome", scope: "session", value: { feasible: false },
        provenance: { source: "local_engine", turnId: this.baseline.turnId },
        observedRevisionId: this.baseline.workingRevisionId, observedFingerprint: this.baseline.contextFingerprint
      });
    }
    return { proposal: result.proposal, preparation: result.preparation };
  }
}
