import type { AgentOperation } from "@/domain/agent-core";
import type { CandidateLayout } from "@/domain/design";
import type { DecisionIntent, DecisionIntentMode } from "@/domain/decision-assistant";
import type { GroundedPlanningPreparation } from "../generalized-planner";
import type { DecisionProposal, DecisionRequestEnvelope } from "@/domain/decision";
import type { AgentTurnRouteIdentity } from "./agent-turn-router";
import {
  AgentToolRegistry,
  type AgentProjectContextSource,
  type AgentProjectScope,
  type AgentProjectSnapshot,
  type AgentToolRuntime,
  type ResolvedReference
} from "./agent-tools";
import {
  AgentActionPolicy,
  scopeEquals,
  type AgentActionScope,
  type AgentCandidateGateProjection,
  type AgentDestructiveConfirmationContext,
  type AgentPolicyAction
} from "./agent-action-policy";
import { AgentEventLog } from "./agent-event-log";
import {
  runtimeError,
  classifyRuntimeError,
  type DecisionAssistantRuntimeError
} from "../runtime-error";
import { sha256Fingerprint } from "../fingerprint";
import type { WorkingMemoryStore } from "./working-memory-store";
import type { DeterministicDecisionPlanner } from "../local-provider";

export type AgentPipelineKind =
  | "none"
  | "capabilities"
  | "scheme_summary"
  | "metric_query"
  | "region_query"
  | "reference_resolution"
  | "analysis"
  | "feasibility"
  | "planning"
  | "candidate_state"
  | "candidate_explanation";

export type AgentReadAction =
  | "capability_inquiry"
  | "scheme_inquiry"
  | "metric_inquiry"
  | "region_inquiry"
  | "reference_resolution"
  | "candidate_read";

export type AgentPipelineSelectionInput = {
  responseType: "answer" | "clarification" | "intent";
  intentMode?: DecisionIntentMode;
  executableRequested?: boolean;
  readAction?: AgentReadAction;
};

const READ_ACTION_PIPELINE: Record<AgentReadAction, AgentPipelineKind> = {
  capability_inquiry: "capabilities",
  scheme_inquiry: "scheme_summary",
  metric_inquiry: "metric_query",
  region_inquiry: "region_query",
  reference_resolution: "reference_resolution",
  candidate_read: "candidate_state"
};

const EXECUTABLE_MODES: readonly DecisionIntentMode[] = ["optimize", "add", "move", "rotate", "remove"];

/**
 * Deterministic pipeline selection. This never re-interprets natural language
 * and never reads Provider answer text.
 */
export function selectAgentPipeline(input: AgentPipelineSelectionInput): AgentPipelineKind {
  if (input.readAction) return READ_ACTION_PIPELINE[input.readAction];
  if (input.responseType === "answer" || input.responseType === "clarification") return "none";
  if (input.intentMode === "analyze") return "analysis";
  if (input.executableRequested && input.intentMode && EXECUTABLE_MODES.includes(input.intentMode)) return "planning";
  // Non-executable goal transition (new/refine) is handled by GoalManager only.
  return "none";
}

export type AgentOperationCoordinatorDeps = {
  contextSource: AgentProjectContextSource;
  planner: DeterministicDecisionPlanner;
  registry: AgentToolRegistry;
  policy: AgentActionPolicy;
  eventLog: AgentEventLog;
  candidateSource?: (candidateId: string, scope: AgentProjectScope) => Promise<CandidateLayout | undefined>;
  now?: () => string;
};

export type AgentOperationInput = {
  pipeline: AgentPipelineKind;
  scope: AgentProjectScope;
  signal: AbortSignal;
  baseline: AgentTurnRouteIdentity;
  getCurrentIdentity: () => AgentTurnRouteIdentity | undefined;
  intent?: DecisionIntent;
  sourceRequirement?: string;
  plannerRequest?: DecisionRequestEnvelope;
  metricId?: string;
  regionId?: string;
  reference?: string;
  candidateId?: string;
  memory?: WorkingMemoryStore;
  onOperation?: (operation: AgentOperation) => void;
  destructiveConfirmation?: AgentDestructiveConfirmationContext;
  candidateGate?: AgentCandidateGateProjection;
};

export type AgentOperationResult = {
  pipeline: AgentPipelineKind;
  toolSequence: string[];
  operations: AgentOperation[];
  outcome: unknown;
  preparation?: GroundedPlanningPreparation;
  proposal?: DecisionProposal;
};

function sameIdentity(left: AgentTurnRouteIdentity, right: AgentTurnRouteIdentity | undefined): boolean {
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

function assertNotStale(input: { baseline: AgentTurnRouteIdentity; getCurrentIdentity: () => AgentTurnRouteIdentity | undefined }): void {
  if (!sameIdentity(input.baseline, input.getCurrentIdentity())) {
    throw runtimeError("stale", "stale_context", { requestId: input.baseline.requestId, turnId: input.baseline.turnId });
  }
}

function scopeFromIdentity(identity: AgentTurnRouteIdentity): AgentActionScope {
  return {
    sessionId: identity.sessionId,
    actorId: identity.actorId,
    projectId: identity.projectId,
    designId: identity.designId
  };
}

function boundedIntentProjection(intent: DecisionIntent): Record<string, unknown> {
  return {
    mode: intent.mode,
    goals: intent.goals.map((goal) => ({
      metricId: goal.metricId,
      direction: goal.direction,
      scope: goal.regionId ? "region" : "global",
      regionId: goal.regionId ?? null
    })),
    referencedDisplayCodes: intent.referencedDisplayCodes
  };
}

/**
 * Executes ONE locally selected deterministic pipeline per turn. It never
 * becomes an autonomous loop and never re-reads Project state per tool: the
 * snapshot is acquired once and passed downstream.
 */
export class AgentOperationCoordinator {
  private readonly now: () => string;
  private operations: AgentOperation[] = [];
  private ordinal = 0;

  constructor(private readonly deps: AgentOperationCoordinatorDeps) {
    this.now = deps.now ?? (() => new Date().toISOString());
  }

  private async digest(
    toolName: string,
    snapshot: AgentProjectSnapshot | undefined,
    extra: Record<string, unknown>
  ): Promise<string> {
    const payload: Record<string, unknown> = { toolName };
    if (snapshot) {
      payload.workingRevisionId = snapshot.workingRevisionId;
      payload.contextFingerprint = snapshot.contextFingerprint;
    }
    Object.assign(payload, extra);
    return sha256Fingerprint(payload);
  }

  private appendOperation(
    input: AgentOperationInput,
    toolName: string,
    toolInputDigest: string,
    outcome: AgentOperation["outcome"],
    runtimeFailureKey: string | undefined,
    startedAt: string
  ): void {
    this.ordinal += 1;
    const operation: AgentOperation = {
      operationId: `agent-op:${input.baseline.turnId}:${input.baseline.requestId}:${this.ordinal}:${toolName}`,
      turnId: input.baseline.turnId,
      toolName,
      toolInputDigest,
      outcome,
      ...(runtimeFailureKey ? { runtimeFailureKey } : {}),
      startedAt,
      finishedAt: this.now()
    };
    this.operations.push(operation);
    input.onOperation?.(operation);
    this.deps.eventLog.recordOperation(input.scope, operation, input.baseline.requestId);
  }

  /**
   * Wraps a single tool invocation so every actually invoked typed tool emits
   * exactly one AgentOperation. Runtime failures emit a runtime_failure
   * operation through onOperation before rethrowing, so the failed operation
   * projection is not lost to the throw.
   */
  private async record<T>(
    input: AgentOperationInput,
    toolName: string,
    snapshot: AgentProjectSnapshot | undefined,
    digestExtra: Record<string, unknown>,
    exec: () => Promise<T>
  ): Promise<T> {
    const startedAt = this.now();
    const toolInputDigest = await this.digest(toolName, snapshot, digestExtra);
    try {
      const value = await exec();
      this.appendOperation(input, toolName, toolInputDigest, "domain_outcome", undefined, startedAt);
      return value;
    } catch (error) {
      const runtime = classifyRuntimeError(error, { requestId: input.baseline.requestId, turnId: input.baseline.turnId }, "unknown");
      this.appendOperation(input, toolName, toolInputDigest, "runtime_failure", `${runtime.stage}:${runtime.code}`, startedAt);
      throw runtime;
    }
  }

  private snapshotFor(input: AgentOperationInput): Promise<AgentProjectSnapshot> {
    return this.record(input, "getCurrentProjectContext", undefined, {}, async () => {
      const snapshot = await this.deps.contextSource.getCurrentSnapshot(input.scope, input.signal);
      assertNotStale(input);
      return snapshot;
    });
  }

  private requestEnvelope(snapshot: AgentProjectSnapshot, input: AgentOperationInput): DecisionRequestEnvelope {
    return {
      evaluateCandidate: input.plannerRequest?.evaluateCandidate,
      evaluatePlan: input.plannerRequest?.evaluatePlan,
      requestId: input.baseline.requestId,
      requestedAt: input.plannerRequest?.requestedAt ?? this.now(),
      signal: input.signal,
      input: { context: snapshot.context, normalizedRequirement: input.sourceRequirement ?? "" }
    };
  }

  private runtime(): AgentToolRuntime {
    return {
      contextSource: this.deps.contextSource,
      planner: this.deps.planner,
      candidateSource: this.deps.candidateSource
    };
  }

  async execute(input: AgentOperationInput): Promise<AgentOperationResult> {
    this.operations = [];
    this.ordinal = 0;
    assertNotStale(input);

    const baselineScope = scopeFromIdentity(input.baseline);
    if (!scopeEquals(input.scope, baselineScope) || !scopeEquals(baselineScope, this.deps.policy.verifiedScope)) {
      return { pipeline: input.pipeline, toolSequence: [], operations: [], outcome: { status: "blocked", reason: "scope_mismatch" } };
    }

    const policyOutcome = this.evaluatePolicy(input);
    if (policyOutcome) return policyOutcome;

    const result = await this.dispatch(input);
    return { ...result, operations: [...this.operations] };
  }

  private evaluatePolicy(input: AgentOperationInput): AgentOperationResult | undefined {
    if (input.pipeline === "none") return undefined;

    const action: AgentPolicyAction =
      input.pipeline === "planning"
        ? { kind: "planning", intent: input.intent }
        : input.pipeline === "feasibility"
          ? { kind: "advisory", intent: input.intent }
          : { kind: "advisory" };

    const result = this.deps.policy.evaluate({
      scope: input.scope,
      action,
      destructiveConfirmation: input.destructiveConfirmation,
      candidateGate: input.candidateGate
    });

    switch (result.decision) {
      case "allow":
        return undefined;
      case "blocked":
        return { pipeline: input.pipeline, toolSequence: [], operations: [], outcome: { status: "blocked", reason: result.reason } };
      case "requires_confirmation":
      case "defer_to_host_gate":
        this.deps.eventLog.recordDomainOutcome(input.scope, result.reason, input.baseline.turnId, input.baseline.requestId);
        return { pipeline: input.pipeline, toolSequence: [], operations: [], outcome: { status: result.decision, reason: result.reason } };
    }
  }

  private async dispatch(input: AgentOperationInput): Promise<Omit<AgentOperationResult, "operations">> {
    switch (input.pipeline) {
      case "none":
        return { pipeline: "none", toolSequence: [], outcome: undefined };

      case "capabilities": {
        const snapshot = await this.snapshotFor(input);
        const tool = this.deps.registry.resolve("getProjectCapabilities")!;
        const outcome = await this.record(input, "getProjectCapabilities", snapshot, {}, () =>
          tool.execute({ snapshot }, this.runtime(), input.signal)
        );
        assertNotStale(input);
        return { pipeline: input.pipeline, toolSequence: ["getCurrentProjectContext", "getProjectCapabilities"], outcome };
      }

      case "scheme_summary": {
        const snapshot = await this.snapshotFor(input);
        const tool = this.deps.registry.resolve("getCurrentSchemeSummary")!;
        const outcome = await this.record(input, "getCurrentSchemeSummary", snapshot, {}, () =>
          tool.execute({ snapshot }, this.runtime(), input.signal)
        );
        assertNotStale(input);
        return { pipeline: input.pipeline, toolSequence: ["getCurrentProjectContext", "getCurrentSchemeSummary"], outcome };
      }

      case "metric_query": {
        if (!input.metricId) throw runtimeError("unknown", "missing_input", { requestId: input.baseline.requestId, turnId: input.baseline.turnId });
        const snapshot = await this.snapshotFor(input);
        const tool = this.deps.registry.resolve("queryMetric")!;
        const outcome = await this.record(input, "queryMetric", snapshot, { metricId: input.metricId }, () =>
          tool.execute({ snapshot, metricId: input.metricId }, this.runtime(), input.signal)
        );
        assertNotStale(input);
        return { pipeline: input.pipeline, toolSequence: ["getCurrentProjectContext", "queryMetric"], outcome };
      }

      case "region_query": {
        if (!input.regionId) throw runtimeError("unknown", "missing_input", { requestId: input.baseline.requestId, turnId: input.baseline.turnId });
        const snapshot = await this.snapshotFor(input);
        const tool = this.deps.registry.resolve("queryRegion")!;
        const outcome = await this.record(input, "queryRegion", snapshot, { regionId: input.regionId }, () =>
          tool.execute({ snapshot, regionId: input.regionId }, this.runtime(), input.signal)
        );
        assertNotStale(input);
        return { pipeline: input.pipeline, toolSequence: ["getCurrentProjectContext", "queryRegion"], outcome };
      }

      case "reference_resolution": {
        if (!input.reference) throw runtimeError("unknown", "missing_input", { requestId: input.baseline.requestId, turnId: input.baseline.turnId });
        const snapshot = await this.snapshotFor(input);
        const tool = this.deps.registry.resolve("resolveReference")!;
        const outcome = await this.record(input, "resolveReference", snapshot, { reference: input.reference }, () =>
          tool.execute({ snapshot, reference: input.reference }, this.runtime(), input.signal)
        );
        assertNotStale(input);
        if (outcome.status === "resolved" && input.memory) {
          input.memory.add({
            kind: "referent",
            scope: "session",
            value: { referenceKind: (outcome.value as ResolvedReference).kind, stableId: (outcome.value as ResolvedReference).id, displayCode: (outcome.value as ResolvedReference).displayCode },
            provenance: { source: "local_engine", turnId: input.baseline.turnId },
            observedRevisionId: snapshot.workingRevisionId,
            observedFingerprint: snapshot.contextFingerprint
          });
        }
        return { pipeline: input.pipeline, toolSequence: ["getCurrentProjectContext", "resolveReference"], outcome };
      }

      case "analysis": {
        const snapshot = await this.snapshotFor(input);
        const tool = this.deps.registry.resolve("analyzeCurrentScheme")!;
        const outcome = await this.record(input, "analyzeCurrentScheme", snapshot, {}, () =>
          tool.execute({ snapshot }, this.runtime(), input.signal)
        );
        assertNotStale(input);
        return { pipeline: input.pipeline, toolSequence: ["getCurrentProjectContext", "analyzeCurrentScheme"], outcome };
      }

      case "feasibility": {
        if (!input.intent || !input.sourceRequirement) throw runtimeError("unknown", "missing_input", { requestId: input.baseline.requestId, turnId: input.baseline.turnId });
        const snapshot = await this.snapshotFor(input);
        const tool = this.deps.registry.resolve("checkPlanningFeasibility")!;
        const outcome = await this.record(input, "checkPlanningFeasibility", snapshot, boundedIntentProjection(input.intent), () =>
          tool.execute({ snapshot, intent: input.intent!, sourceRequirement: input.sourceRequirement! }, this.runtime(), input.signal)
        );
        assertNotStale(input);
        return { pipeline: input.pipeline, toolSequence: ["getCurrentProjectContext", "checkPlanningFeasibility"], outcome, preparation: outcome.preparation };
      }

      case "planning": {
        if (!input.intent || !input.sourceRequirement) throw runtimeError("unknown", "missing_input", { requestId: input.baseline.requestId, turnId: input.baseline.turnId });
        const snapshot = await this.snapshotFor(input);
        const feasibilityTool = this.deps.registry.resolve("checkPlanningFeasibility")!;
        const feasibility = await this.record(input, "checkPlanningFeasibility", snapshot, boundedIntentProjection(input.intent), () =>
          feasibilityTool.execute({ snapshot, intent: input.intent!, sourceRequirement: input.sourceRequirement! }, this.runtime(), input.signal)
        );
        assertNotStale(input);
        if (feasibility.feasible !== true) {
          return {
            pipeline: input.pipeline,
            toolSequence: ["getCurrentProjectContext", "checkPlanningFeasibility"],
            preparation: feasibility.preparation,
            outcome: { status: "infeasible", reason: feasibility.issues[0] }
          };
        }
        const request = this.requestEnvelope(snapshot, input);
        const planTool = this.deps.registry.resolve("requestCandidatePlan")!;
        const outcome = await this.record(input, "requestCandidatePlan", snapshot, boundedIntentProjection(input.intent), () =>
          planTool.execute({ request, intent: input.intent!, sourceRequirement: input.sourceRequirement!, preparation: feasibility.preparation }, this.runtime(), input.signal)
        );
        assertNotStale(input);
        if (input.memory) {
          input.memory.add({
            kind: "planning_outcome",
            scope: "session",
            value: { feasible: outcome.operations.length > 0 },
            provenance: { source: "local_engine", turnId: input.baseline.turnId },
            observedRevisionId: snapshot.workingRevisionId,
            observedFingerprint: snapshot.contextFingerprint
          });
        }
        return { pipeline: input.pipeline, toolSequence: ["getCurrentProjectContext", "checkPlanningFeasibility", "requestCandidatePlan"], outcome, proposal: outcome, preparation: feasibility.preparation };
      }

      case "candidate_state":
      case "candidate_explanation": {
        if (!input.candidateId) throw runtimeError("unknown", "missing_input", { requestId: input.baseline.requestId, turnId: input.baseline.turnId });
        if (!this.deps.candidateSource) throw runtimeError("unknown", "missing_candidate_source", { requestId: input.baseline.requestId, turnId: input.baseline.turnId });
        const candidate = await this.deps.candidateSource(input.candidateId, input.scope);
        assertNotStale(input);
        if (!candidate) return { pipeline: input.pipeline, toolSequence: [], outcome: { status: "candidate_not_found" } };
        const toolName = input.pipeline === "candidate_state" ? "getCandidateState" : "explainCandidate";
        const tool = this.deps.registry.resolve(toolName)!;
        const outcome = await this.record(input, toolName, undefined, { candidateId: input.candidateId }, () =>
          tool.execute({ candidate }, this.runtime(), input.signal)
        );
        assertNotStale(input);
        return { pipeline: input.pipeline, toolSequence: [toolName], outcome };
      }

      default:
        throw runtimeError("unknown", "unknown_pipeline", { requestId: input.baseline.requestId, turnId: input.baseline.turnId });
    }
  }
}
