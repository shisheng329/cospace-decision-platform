"use client";

import { create } from "zustand";
import type { DecisionContextBundle, DecisionInsight, DecisionProposal, DecisionRequestEnvelope } from "@/domain/decision";
import type {
  AssistantDecisionResponse,
  AssistantLocale,
  DecisionAssistantRequestEnvelope,
  DecisionAssistantTimelineEntry,
  DecisionConversationMessage,
  DecisionEvidenceCatalogItem,
  DecisionIntent,
  DestructiveIntentState
} from "@/domain/decision-assistant";
import type { SpatialAnalysisState } from "@/domain/design";
import type { LayoutTransaction } from "@/domain/layout";
import type { PlacedSpaceUnit, Project } from "@/domain/types";
import { buildDecisionContext } from "@/engines/decision-engine/context";
import { buildIntentTargetAggregate } from "@/engines/decision-engine/intent-target";
import { generateDecisionInsights } from "@/engines/decision-engine/insights";
import { getDecisionCryptoReadiness } from "@/engines/decision-engine/fingerprint";
import { applyLayoutTransaction, createLayoutTransaction } from "@/engines/layout-operation-engine";
import { buildDecisionAssistantSemanticContext } from "@/engines/decision-engine/semantic-context";
import { RemoteDecisionLanguageInterpreter } from "@/engines/decision-engine/language-interpreter";
import { LocalDecisionLanguageInterpreter } from "@/engines/decision-engine/local-language-interpreter";
import { LocalDecisionProvider, normalizeRequirement } from "@/engines/decision-engine/local-provider";
import {
  classifyRuntimeError,
  DecisionAssistantRuntimeError,
  runtimeError,
  type DecisionAssistantRuntimeErrorSnapshot
} from "@/engines/decision-engine/runtime-error";
import { recordRuntimeFailure, useRuntimeFailureStore } from "./runtime-failure-store";
import { clearCandidatePlanningGateSession } from "./candidate-planning-gate";
import {
  DecisionAssistantSession,
  DecisionAssistantStaleError,
  decisionEvaluationDeltas,
  type DecisionAssistantRequestIdentity,
  type DecisionAssistantSessionResult,
  type PlanningContinuation
} from "@/engines/decision-engine/assistant-session";
import { appendConversationExchange, plannerOutcomeConversationSummary } from "@/engines/decision-engine/conversation-policy";
import { decisionMetricObservations, decisionMetricScoreChanges, decisionScoreDeltas } from "@/engines/decision-engine/metric-evaluation";
import type { AssistantLayoutChangeRecord, LocalCandidateConversationSummary } from "@/engines/decision-engine/conversation-router";
import {
  activateAgent,
  commitAssistantLifecycleTurn,
  endCurrentGoal as endCurrentGoalAgent,
  recordProposalProvenance
} from "./agent-runtime-bridge";
import type { AgentEndGoalResult } from "@/engines/decision-engine/agent-core/agent-host-runtime";

export type InsightRequestInput = {
  beforePlacedUnits: PlacedSpaceUnit[];
  afterPlacedUnits: PlacedSpaceUnit[];
  transaction: LayoutTransaction;
  designId?: string;
  beforeRevisionId?: string;
  sourceRevisionId: string;
  analysisState?: SpatialAnalysisState;
  selectedPlacementId?: string;
  selectedSpaceUnitId?: string;
  candidateReviewActive?: boolean;
  triggerTransactionId?: string;
  sourceContextFingerprint?: string;
  isCurrent?: () => boolean;
};

type ProposalRequestInput = {
  project: Project;
  placedUnits: PlacedSpaceUnit[];
  workingRevisionId: string;
  designId?: string;
  analysisState?: SpatialAnalysisState;
  selectedPlacementId?: string;
  selectedSpaceUnitId?: string;
  locale?: AssistantLocale;
  designName?: string;
  activeCandidate?: LocalCandidateConversationSummary;
  isCurrent?: () => boolean;
};

export type TurnRecoveryState =
  | "idle"
  | "requesting"
  | "failed"
  | "retrying"
  | "local_fallback_running"
  | "stale"
  | "recovered"
  | "completed";

type AssistantRecoveryBaseline = DecisionAssistantRequestIdentity & {
  metricCatalogRevision: string;
};

export type FailedAssistantTurn = {
  turnId: string;
  requestId: string;
  message: string;
  failureKey: string;
  runtimeError: DecisionAssistantRuntimeErrorSnapshot;
  recoveryState: Extract<TurnRecoveryState, "failed" | "retrying" | "local_fallback_running" | "stale">;
  baseline?: AssistantRecoveryBaseline;
};

type AssistantRecoveryRequest = {
  mode: "remote" | "local";
  snapshot: FailedAssistantTurn;
};

export type AssistantRecoveryAction = "retry" | "local_fallback" | "regenerate_current";

export function recoveryActionsForFailure(snapshot?: FailedAssistantTurn): AssistantRecoveryAction[] {
  if (!snapshot) return [];
  const recoverability = snapshot.runtimeError.recoverability;
  if (recoverability === "regenerate_current") return ["regenerate_current"];
  if (recoverability === "none") return [];
  if (recoverability === "retry_with_local_fallback") return ["retry", "local_fallback"];
  return ["retry"];
}

export type AssistantInteractionStatus = "idle" | "interpreting" | "planning" | "ready" | "error";

type AssistantState = {
  insights: DecisionInsight[];
  insightStatus: "idle" | "calculating" | "ready" | "error";
  insightError?: string;
  insightRequestId?: string;
  insightSourceRevisionId?: string;
  insightSourceContextFingerprint?: string;
  insightSourceTransactionId?: string;
  proposalInput: string;
  proposal?: DecisionProposal;
  proposalStatus: "idle" | "calculating" | "ready" | "error";
  proposalError?: string;
  repeatedCandidateNote?: string;
  interactionStatus: AssistantInteractionStatus;
  activeRequestIdentity?: { turnId: string; requestId: string; startedAt: string };
  assistantResponse?: AssistantDecisionResponse;
  assistantEvidenceCatalog: DecisionEvidenceCatalogItem[];
  conversation: DecisionConversationMessage[];
  timeline: DecisionAssistantTimelineEntry[];
  retainedIntent?: DecisionIntent;
  retainedIntentBaseline?: DecisionAssistantRequestIdentity;
  retainedIntentRequirement?: string;
  planningContinuation?: PlanningContinuation;
  planningContinuationBaseline?: DecisionAssistantRequestIdentity;
  continuationFailureKey?: string;
  failedTurn?: FailedAssistantTurn;
  recoveryState: TurnRecoveryState;
  destructiveIntentState?: DestructiveIntentState;
  modelUnavailable: boolean;
  contextualPrompt?: { triggerTransactionId: string; text: string };
  lastLayoutChange?: AssistantLayoutChangeRecord;
  setProposalInput: (value: string) => void;
  setContextualPrompt: (triggerTransactionId: string, text: string) => void;
  clearConversation: () => void;
  appendCandidateReference: (candidateId: string, resumed?: boolean, content?: string) => void;
  clearProposal: () => void;
  restoreProposal: (proposal: DecisionProposal) => void;
  cancelAssistantRequest: () => void;
  invalidateForLayoutChange: () => void;
  requestProposal: (input: ProposalRequestInput) => Promise<DecisionProposal | undefined>;
  requestAssistant: (input: ProposalRequestInput, recovery?: AssistantRecoveryRequest) => Promise<DecisionAssistantSessionResult | undefined>;
  recoverFailedAssistant: (input: ProposalRequestInput, mode: "remote" | "local") => Promise<DecisionAssistantSessionResult | undefined>;
  planRetainedIntent: (input: ProposalRequestInput) => Promise<DecisionProposal | undefined>;
  regenerateRetainedFromCurrent: (input: ProposalRequestInput) => Promise<DecisionProposal | undefined>;
  endCurrentGoal: (input: ProposalRequestInput) => Promise<AgentEndGoalResult>;
  requestInsight: (project: Project, input: InsightRequestInput) => Promise<void>;
  clearInsights: () => void;
};

let insightSequence = 0;
let proposalSequence = 0;
let insightController: AbortController | undefined;
let proposalController: AbortController | undefined;
const assistantSession = new DecisionAssistantSession(new RemoteDecisionLanguageInterpreter());
const localAssistantSession = new DecisionAssistantSession(new LocalDecisionLanguageInterpreter());
const legacyLocalProvider = new LocalDecisionProvider();
let activeAssistantIdentity: DecisionAssistantRequestIdentity | undefined;
let activeAssistantRequestId: string | undefined;
let activeAssistantTurn: Omit<FailedAssistantTurn, "failureKey" | "runtimeError" | "recoveryState"> | undefined;
const terminalAssistantRequestIds = new Set<string>();

let lastMaterializedOptionShapes: string[] = [];

function optionShapes(proposal: DecisionProposal): string[] {
  const option = proposal.candidateOptions?.[0];
  if (!option) return [];
  const byId = new Map(proposal.operations.map((proposed) => [proposed.operation.id, proposed.operation]));
  return option.operationIds.map((id) => {
    const operation = byId.get(id);
    if (!operation) return `id:${id}`;
    if (operation.kind === "add") return `add:${operation.placement.spaceUnitId}:${operation.placement.row}:${operation.placement.col}:${operation.placement.rotationDeg}`;
    if (operation.kind === "remove") return `remove:${operation.placement.id}`;
    if (operation.kind === "move") return `move:${operation.before.id}:${operation.after.row}:${operation.after.col}:${operation.after.rotationDeg}`;
    if (operation.kind === "rotate") return `rotate:${operation.before.id}:${operation.after.rotationDeg}`;
    return `set-locked:${operation.before.id}`;
  }).sort();
}

export function deriveRepeatedCandidateNote(proposal: DecisionProposal | undefined): string | undefined {
  if (!proposal || (proposal.candidateOptions?.length ?? 0) === 0) return undefined;
  // Compare canonical operation shapes rather than generated operation IDs:
  // proposals for different requests re-hash IDs, so identical physical
  // operations were never recognized as repetitions.
  const recommendedShapes = optionShapes(proposal);
  const previous = lastMaterializedOptionShapes;
  lastMaterializedOptionShapes = [...recommendedShapes];
  if (previous.length > 0 && previous.length === recommendedShapes.length && previous.every((shape, index) => shape === recommendedShapes[index])) {
    return "与上一次方案相同：该操作在现行约束下仍为最优，你仍可查看或采用。";
  }
  return undefined;
}


function nextRequestId(prefix: string, sequence: number) {
  return `${prefix}-${sequence + 1}`;
}

function nextUuid(prefix: string) {
  return `${prefix}-${crypto.randomUUID()}`;
}

function isAbortError(error: unknown) {
  return error instanceof DOMException && error.name === "AbortError";
}

function reportDecisionRuntimeFailure(phase: "context" | "proposal" | "insight", error: unknown, metadata?: { revisionId?: string }) {
  if (process.env.NODE_ENV === "production") return;
  const runtimeFailure = error instanceof DecisionAssistantRuntimeError ? error : undefined;
  console.warn("[decision-runtime]", {
    phase,
    readiness: getDecisionCryptoReadiness(),
    errorName: error instanceof Error ? error.name : "UnknownError",
    stage: runtimeFailure?.stage ?? "unknown",
    code: runtimeFailure?.code ?? "unclassified",
    requestId: runtimeFailure?.requestId,
    turnId: runtimeFailure?.turnId,
    revisionId: metadata?.revisionId
  });
}

function productFailureMessage(phase: "proposal" | "insight") {
  return phase === "proposal"
    ? "\u6682\u65f6\u65e0\u6cd5\u751f\u6210\u53ef\u6267\u884c\u5efa\u8bae\uff0c\u8bf7\u68c0\u67e5\u5f53\u524d\u5e03\u5c40\u540e\u91cd\u8bd5\u3002"
    : "\u5f53\u524d\u5e03\u5c40\u7684\u53cd\u9988\u6682\u65f6\u4e0d\u53ef\u7528\uff0c\u8bf7\u7a0d\u540e\u91cd\u8bd5\u3002";
}

function reportAssistantLifecycle(event: string, metadata: Record<string, unknown>) {
  if (process.env.NODE_ENV !== "development") return;
  console.info("[decision-assistant-client-lifecycle]", { event, ...metadata });
}

function markAssistantRequestTerminal(requestId: string) {
  if (terminalAssistantRequestIds.has(requestId)) return false;
  terminalAssistantRequestIds.add(requestId);
  if (terminalAssistantRequestIds.size > 200) {
    const first = terminalAssistantRequestIds.values().next().value;
    if (first) terminalAssistantRequestIds.delete(first);
  }
  return true;
}

function createPlannerRequest(input: ProposalRequestInput, bundle: DecisionContextBundle, requestId: string, requestedAt: string, controller: AbortController): DecisionRequestEnvelope {
  const evaluateOperations = async (operations: import("@/domain/layout").LayoutOperation[], targetRegion?: import("@/domain/decision").TargetRegionSnapshot) => {
    const applied = applyLayoutTransaction(input.project, input.placedUnits, createLayoutTransaction("Evaluate decision plan", operations, "candidate"));
    if (!applied.ok) return { valid: false, globalDeltas: {}, targetDeltas: {}, scoreDeltas: {}, metricObservations: {} };
    const projected = await buildDecisionContext({ project: input.project, placedUnits: applied.placedUnits, workingRevisionId: `${input.workingRevisionId}:candidate-evaluation`, designId: input.designId, analysisState: input.analysisState, signal: controller.signal });
    const currentByLayer = new Map(bundle.context.analysisResults.map((result) => [result.layerId, result.aggregate?.value ?? null]));
    const globalDeltas = Object.fromEntries(projected.context.analysisResults.map((result) => {
      const before = currentByLayer.get(result.layerId) ?? null;
      const after = result.aggregate?.value ?? null;
      return [result.layerId, before !== null && after !== null ? after - before : null];
    }));
    const targetDeltas = targetRegion ? (() => {
      const beforeTarget = buildIntentTargetAggregate(bundle.context, targetRegion);
      const afterTarget = buildIntentTargetAggregate(projected.context, targetRegion);
      const layerIds = new Set([...Object.keys(beforeTarget.layers), ...Object.keys(afterTarget.layers)]);
      return Object.fromEntries([...layerIds].map((layerId) => {
        const before = beforeTarget.layers[layerId]?.value ?? null;
        const after = afterTarget.layers[layerId]?.value ?? null;
        return [layerId, before !== null && after !== null ? after - before : null];
      }));
    })() : {};
    return {
      valid: true,
      globalDeltas,
      targetDeltas,
      scoreDeltas: decisionScoreDeltas(bundle.context, projected.context),
      metricObservations: decisionMetricObservations(bundle.context, projected.context, targetRegion)
    };
  };
  return {
    requestId,
    requestedAt,
    signal: controller.signal,
    input: { context: bundle.context, normalizedRequirement: "structured-intent" },
    evaluateCandidate: (operation, targetRegion) => evaluateOperations([operation], targetRegion),
    evaluatePlan: evaluateOperations
  };
}

function assistantMessage(response: AssistantDecisionResponse) {
  return response.message.slice(0, 1000);
}

export function contextualPromptForTransaction(transaction: LayoutTransaction) {
  const operation = transaction.operations[0];
  if (!operation) return "分析刚刚完成的布局调整对方案评分和环境表现的影响";
  if (operation.kind === "add") return "检查新增单元对绿化、日照和通行空间的影响";
  if (operation.kind === "move") return "分析刚刚移动的空间单元对当前方案的主要影响";
  if (operation.kind === "rotate") return "分析刚刚旋转的空间单元对日照、通风和空间关系的影响";
  if (operation.kind === "remove") return "分析移除空间单元后对功能、环境和空间效率的影响";
  return "分析刚刚完成的布局调整对方案评分和环境表现的影响";
}

const TIMELINE_LIMIT = 100;

function appendTimeline(current: DecisionAssistantTimelineEntry[], ...entries: DecisionAssistantTimelineEntry[]) {
  return [...current, ...entries].slice(-TIMELINE_LIMIT);
}

export const useDecisionAssistantStore = create<AssistantState>((set, get) => ({
  insights: [],
  insightStatus: "idle",
  insightError: undefined,
  insightRequestId: undefined,
  insightSourceRevisionId: undefined,
  insightSourceContextFingerprint: undefined,
  proposalInput: "",
  proposal: undefined,
  proposalStatus: "idle",
  proposalError: undefined,
  interactionStatus: "idle",
  activeRequestIdentity: undefined,
  assistantResponse: undefined,
  assistantEvidenceCatalog: [],
  conversation: [],
  timeline: [],
  retainedIntent: undefined,
  retainedIntentBaseline: undefined,
  retainedIntentRequirement: undefined,
  planningContinuation: undefined,
  planningContinuationBaseline: undefined,
  continuationFailureKey: undefined,
  failedTurn: undefined,
  recoveryState: "idle",
  destructiveIntentState: undefined,
  modelUnavailable: false,
  contextualPrompt: undefined,
  setProposalInput: (value) => set({ proposalInput: value }),
  setContextualPrompt: (triggerTransactionId, text) => set({ contextualPrompt: { triggerTransactionId, text } }),
  clearConversation: () => {
    const state = get();
    if (
      state.interactionStatus === "interpreting"
      || state.interactionStatus === "planning"
      || state.proposalStatus === "calculating"
      || state.activeRequestIdentity !== undefined
    ) {
      return;
    }
    const currentFailure = get().failedTurn?.failureKey;
    if (currentFailure) useRuntimeFailureStore.getState().protect(currentFailure, false);
    set({
      assistantResponse: undefined,
      assistantEvidenceCatalog: [],
      conversation: [],
      timeline: [],
      retainedIntent: undefined,
      retainedIntentBaseline: undefined,
      retainedIntentRequirement: undefined,
      planningContinuation: undefined,
      planningContinuationBaseline: undefined,
      continuationFailureKey: undefined,
      failedTurn: undefined,
      recoveryState: "idle",
      destructiveIntentState: undefined,
      modelUnavailable: false,
      contextualPrompt: undefined,
      interactionStatus: "idle",
      proposal: undefined,
      proposalStatus: "idle",
      proposalError: undefined,
      repeatedCandidateNote: undefined
    });
  },
  appendCandidateReference: (candidateId, resumed = false, content) => {
    if (get().timeline.some((entry) => entry.candidateId === candidateId && (entry.kind === "candidate" || entry.kind === "resumed-candidate"))) return;
    set({ timeline: appendTimeline(get().timeline, {
      entryId: `${resumed ? "resumed" : "candidate"}-${candidateId}`,
      kind: resumed ? "resumed-candidate" : "candidate",
      role: "assistant",
      content: content ?? (resumed ? "你有一组尚未处理的调整方案。" : "我已经根据当前目标生成了可比较的调整方案。"),
      createdAt: new Date().toISOString(),
      candidateId
    }) });
  },
  clearProposal: () => set({ proposal: undefined, proposalStatus: "idle", proposalError: undefined, repeatedCandidateNote: undefined }),
  restoreProposal: (proposal) => set({ proposal, proposalStatus: "ready", proposalError: undefined, repeatedCandidateNote: deriveRepeatedCandidateNote(proposal) }),
  cancelAssistantRequest: () => {
    proposalController?.abort();
    proposalController = undefined;
    activeAssistantIdentity = undefined;
    activeAssistantRequestId = undefined;
    activeAssistantTurn = undefined;
    set({
      proposalStatus: "idle",
      proposalError: undefined,
      proposal: undefined,
      interactionStatus: "idle",
      activeRequestIdentity: undefined,
      recoveryState: "idle",
      retainedIntent: undefined,
      retainedIntentBaseline: undefined,
      retainedIntentRequirement: undefined,
      planningContinuation: undefined,
      planningContinuationBaseline: undefined,
      continuationFailureKey: undefined,
      destructiveIntentState: undefined,
      repeatedCandidateNote: undefined
    });
  },
  invalidateForLayoutChange: () => {
    clearCandidatePlanningGateSession();
    const assistantRequestWasActive = get().interactionStatus === "interpreting" || get().interactionStatus === "planning";
    const failedTurn = get().failedTurn;
    const activeTurn = activeAssistantTurn;
    proposalController?.abort();
    insightController?.abort();
    proposalController = undefined;
    insightController = undefined;
    activeAssistantIdentity = undefined;
    activeAssistantRequestId = undefined;
    activeAssistantTurn = undefined;
    const staleSnapshot = activeTurn
      ? (() => { const error = runtimeError("stale", "stale_context", activeTurn, { recoverability: "regenerate_current" }); const failure = recordRuntimeFailure("assistant_turn", activeTurn.turnId, error); return { ...activeTurn, failureKey: failure.failureKey, runtimeError: error.snapshot(), recoveryState: "stale" as const }; })()
      : failedTurn
        ? (() => { const error = runtimeError("stale", "stale_context", failedTurn, { recoverability: "regenerate_current" }); const failure = recordRuntimeFailure("assistant_turn", failedTurn.turnId, error); return { ...failedTurn, failureKey: failure.failureKey, runtimeError: error.snapshot(), recoveryState: "stale" as const }; })()
        : undefined;
    const recoveryBecameStale = Boolean(staleSnapshot);
    const timelineWithoutPreviousFailure = failedTurn
      ? get().timeline.filter((entry) => !(entry.kind === "error" && entry.requestId === failedTurn.requestId))
      : get().timeline;
    const timeline = recoveryBecameStale && staleSnapshot
      ? appendTimeline(timelineWithoutPreviousFailure, {
        entryId: `${staleSnapshot.requestId}-stale-entry`,
        kind: "error",
        role: "system",
        content: "方案已更新，请基于最新方案重新生成。",
        createdAt: new Date().toISOString(),
        turnId: staleSnapshot.turnId,
        requestId: staleSnapshot.requestId
      })
      : timelineWithoutPreviousFailure;
    set({
      insights: [],
      insightStatus: "idle",
      insightError: undefined,
      insightRequestId: undefined,
      insightSourceRevisionId: undefined,
      insightSourceContextFingerprint: undefined,
      insightSourceTransactionId: undefined,
      proposal: undefined,
      proposalStatus: recoveryBecameStale ? "error" : "idle",
      proposalError: recoveryBecameStale ? "方案已更新，请基于最新方案重新生成。" : undefined,
      interactionStatus: recoveryBecameStale ? "error" : "idle",
      recoveryState: recoveryBecameStale ? "stale" : "idle",
      assistantResponse: assistantRequestWasActive ? undefined : get().assistantResponse,
      assistantEvidenceCatalog: assistantRequestWasActive ? [] : get().assistantEvidenceCatalog,
      retainedIntent: assistantRequestWasActive ? undefined : get().retainedIntent,
      retainedIntentBaseline: assistantRequestWasActive ? undefined : get().retainedIntentBaseline,
      retainedIntentRequirement: assistantRequestWasActive ? undefined : get().retainedIntentRequirement,
      planningContinuation: assistantRequestWasActive ? undefined : get().planningContinuation,
      planningContinuationBaseline: assistantRequestWasActive ? undefined : get().planningContinuationBaseline,
      failedTurn: staleSnapshot,
      timeline,
      modelUnavailable: false,
      destructiveIntentState: undefined,
      repeatedCandidateNote: undefined
    });
  },
  clearInsights: () => {
    insightController?.abort();
    set({ insights: [], insightStatus: "idle", insightError: undefined, insightRequestId: undefined, insightSourceRevisionId: undefined, insightSourceContextFingerprint: undefined, insightSourceTransactionId: undefined });
  },
  requestProposal: async (input) => {
    proposalController?.abort();
    proposalController = new AbortController();
    const controller = proposalController;
    const requestId = nextRequestId("decision-request", proposalSequence++);
    const requestedAt = new Date().toISOString();
    const normalizedRequirement = normalizeRequirement(get().proposalInput);
    if (!normalizedRequirement) {
      set({ proposal: undefined, proposalStatus: "error", proposalError: "\u8bf7\u8f93\u5165\u5e0c\u671b\u6539\u5584\u7684\u7a7a\u95f4\u76ee\u6807\u3002" });
      return undefined;
    }
    set({ proposalStatus: "calculating", proposalError: undefined, proposal: undefined });
    try {
      const bundle = await buildDecisionContext({
        project: input.project,
        placedUnits: input.placedUnits,
        workingRevisionId: input.workingRevisionId,
        designId: input.designId,
        selectedPlacementId: input.selectedPlacementId,
        selectedSpaceUnitId: input.selectedSpaceUnitId,
        analysisState: input.analysisState,
        signal: controller.signal
      });
      if (input.isCurrent && !input.isCurrent()) return undefined;
      const request: DecisionRequestEnvelope = {
        requestId,
        requestedAt,
        signal: controller.signal,
        input: { context: bundle.context, normalizedRequirement },
        evaluateCandidate: async (operation, targetRegion) => {
          const applied = applyLayoutTransaction(input.project, input.placedUnits, createLayoutTransaction("Evaluate decision candidate", [operation], "candidate"));
          if (!applied.ok) return { valid: false, globalDeltas: {}, targetDeltas: {} };
          const projected = await buildDecisionContext({ project: input.project, placedUnits: applied.placedUnits, workingRevisionId: `${input.workingRevisionId}:candidate-evaluation`, designId: input.designId, analysisState: input.analysisState, signal: controller.signal });
          const currentByLayer = new Map(bundle.context.analysisResults.map((result) => [result.layerId, result.aggregate?.value ?? null]));
          const globalDeltas = Object.fromEntries(projected.context.analysisResults.map((result) => {
            const before = currentByLayer.get(result.layerId) ?? null;
            const after = result.aggregate?.value ?? null;
            return [result.layerId, before !== null && after !== null ? after - before : null];
          }));
          const targetDeltas = targetRegion ? (() => {
            const beforeTarget = buildIntentTargetAggregate(bundle.context, targetRegion);
            const afterTarget = buildIntentTargetAggregate(projected.context, targetRegion);
            const layerIds = new Set([...Object.keys(beforeTarget.layers), ...Object.keys(afterTarget.layers)]);
            return Object.fromEntries([...layerIds].map((layerId) => {
              const before = beforeTarget.layers[layerId]?.value ?? null;
              const after = afterTarget.layers[layerId]?.value ?? null;
              return [layerId, before !== null && after !== null ? after - before : null];
            }));
          })() : {};
          return { valid: true, globalDeltas, targetDeltas };
        }
      };
      const proposal = await legacyLocalProvider.generate(request);
      if (input.isCurrent && !input.isCurrent()) return undefined;
      if (controller.signal.aborted) return undefined;
      set({ proposal, proposalStatus: "ready", proposalError: undefined });
      return proposal;
    } catch (error) {
      if (isAbortError(error)) return;
      reportDecisionRuntimeFailure("proposal", error);
      set({ proposal: undefined, proposalStatus: "error", proposalError: productFailureMessage("proposal") });
      return undefined;
    }
  },
  requestAssistant: async (input, recovery) => {
    if (recovery && (recovery.snapshot.recoveryState === "retrying" || recovery.snapshot.recoveryState === "local_fallback_running")) return undefined;
    proposalController?.abort();
    proposalController = new AbortController();
    const controller = proposalController;
    const requestId = nextUuid("assistant-request");
    const requestedAt = new Date().toISOString();
    const requestStartedAt = performance.now();
    const message = (recovery?.snapshot.message ?? get().proposalInput).trim().slice(0, 2000);
    const turnId = recovery?.snapshot.turnId ?? nextUuid("assistant-turn");
    if (!message) {
      set({ interactionStatus: "error", proposalStatus: "error", proposalError: "请描述你想了解或调整的空间问题。" });
      return undefined;
    }
    activeAssistantRequestId = requestId;
    const recoveryState: TurnRecoveryState = recovery
      ? recovery.mode === "local" ? "local_fallback_running" : "retrying"
      : "requesting";
    activeAssistantTurn = { turnId, requestId, message, baseline: undefined };
    reportAssistantLifecycle("request_start", {
      turnId,
      requestId,
      recoveryOfRequestId: recovery?.snapshot.requestId,
      recoveryMode: recovery?.mode,
      recoveryState
    });
    const userEntry: DecisionAssistantTimelineEntry = {
      entryId: `${requestId}-user-entry`,
      kind: "user",
      role: "user",
      content: message,
      createdAt: requestedAt,
      turnId,
      requestId
    };
    const previousFailure = recovery?.snapshot ?? get().failedTurn;
    const timelineWithoutRecoveredError = previousFailure
      ? get().timeline.filter((entry) => !(entry.kind === "error" && entry.requestId === previousFailure.requestId))
      : get().timeline;
    set({
      interactionStatus: recovery?.mode === "local" ? "planning" : "interpreting",
      activeRequestIdentity: { turnId, requestId, startedAt: requestedAt },
      proposalStatus: "calculating",
      proposalError: undefined,
      proposal: undefined,
      assistantResponse: undefined,
      assistantEvidenceCatalog: [],
      modelUnavailable: false,
      proposalInput: "",
      failedTurn: recovery ? { ...recovery.snapshot, recoveryState: recoveryState === "local_fallback_running" ? "local_fallback_running" : "retrying" } : undefined,
      recoveryState,
      timeline: recovery ? timelineWithoutRecoveredError : appendTimeline(timelineWithoutRecoveredError, userEntry)
    });
    try {
      let bundle: Awaited<ReturnType<typeof buildDecisionContext>>;
      try {
        bundle = await buildDecisionContext({
          project: input.project,
          placedUnits: input.placedUnits,
          workingRevisionId: input.workingRevisionId,
          designId: input.designId,
          selectedPlacementId: input.selectedPlacementId,
          selectedSpaceUnitId: input.selectedSpaceUnitId,
          analysisState: input.analysisState,
          signal: controller.signal
        });
      } catch (error) {
        throw classifyRuntimeError(error, { requestId, turnId }, "context_build");
      }
      // A superseded (not aborted) request must fail loudly through the stale
      // path instead of returning silently: the UI was left spinning with no
      // error and no recovery button.
      if (controller.signal.aborted) return undefined;
      if (input.isCurrent && !input.isCurrent()) throw new DecisionAssistantStaleError();
      const semanticContext = buildDecisionAssistantSemanticContext({
        project: input.project,
        context: bundle.context,
        locale: input.locale ?? "zh",
        designName: input.designName
      });
      const assistantRequest: DecisionAssistantRequestEnvelope = {
        projectId: input.project.id,
        designId: input.designId,
        workingRevisionId: input.workingRevisionId,
        contextFingerprint: bundle.contextFingerprint,
        turnId,
        requestId,
        recoveryOfRequestId: recovery?.snapshot.requestId,
        message,
        recentConversation: get().conversation,
        semanticContext
      };
      const baseline: DecisionAssistantRequestIdentity = {
        projectId: assistantRequest.projectId,
        designId: assistantRequest.designId,
        workingRevisionId: assistantRequest.workingRevisionId,
        contextFingerprint: assistantRequest.contextFingerprint,
        requestId: assistantRequest.requestId
      };
      activeAssistantIdentity = baseline;
      activeAssistantTurn = {
        turnId,
        requestId,
        message,
        baseline: { ...baseline, metricCatalogRevision: bundle.context.metricCatalogRevision }
      };
      const recoveryBaseline = recovery?.snapshot.baseline;
      if (recoveryBaseline && (
        recoveryBaseline.projectId !== input.project.id
        || recoveryBaseline.designId !== input.designId
        || recoveryBaseline.workingRevisionId !== input.workingRevisionId
        || recoveryBaseline.contextFingerprint !== bundle.contextFingerprint
        || recoveryBaseline.metricCatalogRevision !== bundle.context.metricCatalogRevision
      )) {
        reportAssistantLifecycle("recovery_rebased", {
          turnId,
          requestId,
          recoveryOfRequestId: recovery.snapshot.requestId,
          previousRevisionId: recoveryBaseline.workingRevisionId,
          currentRevisionId: input.workingRevisionId
        });
      }
      const getCurrentIdentity = () => controller.signal.aborted
        || activeAssistantIdentity?.requestId !== requestId
        || (input.isCurrent && !input.isCurrent())
        ? undefined
        : activeAssistantIdentity;
      const plannerRequest = createPlannerRequest(input, bundle, requestId, requestedAt, controller);
      let result: DecisionAssistantSessionResult;
      if (recovery?.mode === "local") {
        result = await localAssistantSession.interpretAndMaybePlan({
          assistantRequest,
          plannerRequest,
          userTurnId: `${turnId}-user`,
          previousDestructiveIntentState: get().destructiveIntentState,
          activeCandidate: input.activeCandidate,
          lastLayoutChange: get().lastLayoutChange,
          getCurrentIdentity
        });
      } else {
        result = await assistantSession.interpretAndMaybePlan({
          assistantRequest,
          plannerRequest,
          userTurnId: `${turnId}-user`,
          previousDestructiveIntentState: get().destructiveIntentState,
          activeCandidate: input.activeCandidate,
          lastLayoutChange: get().lastLayoutChange,
          getCurrentIdentity
        });
      }
      if (!getCurrentIdentity()) throw new DecisionAssistantStaleError();
      const plannerOutcomeSummary = result.proposal ? plannerOutcomeConversationSummary(result.proposal) : undefined;
      const conversation = appendConversationExchange(
        get().conversation,
        { turnId: `${turnId}-user`, role: "user", content: message },
        {
          turnId: `${turnId}-assistant`,
          role: "assistant",
          content: plannerOutcomeSummary ?? assistantMessage(result.response),
          source: plannerOutcomeSummary ? "planner_outcome" : result.responseSource
        }
      );
      if (!markAssistantRequestTerminal(requestId)) return undefined;
      if (previousFailure) {
        useRuntimeFailureStore.getState().protect(previousFailure.failureKey, false);
        useRuntimeFailureStore.getState().clear("assistant_turn", previousFailure.turnId);
      }
      activateAgent(input.project.id, input.designId);
      await commitAssistantLifecycleTurn({
        turnId,
        message,
        response: result.response,
        context: bundle.context,
        contextFingerprint: bundle.contextFingerprint,
        metricAliases: semanticContext.metricCatalog.flatMap((metric) => [metric.metricId, metric.label, ...metric.aliases]),
        requestId
      });
      if (result.proposal) recordProposalProvenance(result.proposal.proposalId);
      set({
        assistantResponse: result.response,
        assistantEvidenceCatalog: semanticContext.evidenceCatalog,
        conversation,
        proposalInput: "",
        proposal: result.proposal,
        proposalStatus: result.proposal ? "ready" : "idle",
        proposalError: undefined,
        repeatedCandidateNote: deriveRepeatedCandidateNote(result.proposal),
        interactionStatus: "ready",
        activeRequestIdentity: undefined,
        retainedIntent: result.retainedIntent,
        retainedIntentBaseline: result.retainedIntent ? baseline : undefined,
        retainedIntentRequirement: result.retainedIntent ? message : undefined,
        planningContinuation: result.planningContinuation,
        planningContinuationBaseline: result.planningContinuation ? baseline : undefined,
        destructiveIntentState: result.destructiveIntentState,
        modelUnavailable: false,
        failedTurn: undefined,
        recoveryState: recovery ? "recovered" : "completed",
        timeline: appendTimeline(get().timeline, {
          entryId: `${requestId}-assistant-entry`,
          kind: "assistant",
          role: "assistant",
          content: plannerOutcomeSummary ?? assistantMessage(result.response),
          source: plannerOutcomeSummary ? "planner_outcome" : result.responseSource,
          // Preserve the structured response for every visible assistant turn.
          // Study logging reads evidence and response type from this field even
          // when no Candidate/planner summary is produced.
          providerResponse: result.response,
          createdAt: new Date().toISOString(),
          turnId,
          recoveryOfRequestId: recovery?.snapshot.requestId,
          requestId,
          contextFingerprint: bundle.contextFingerprint,
          durationMs: Math.max(0, performance.now() - requestStartedAt)
        })
      });
      reportAssistantLifecycle("request_success", {
        turnId,
        requestId,
        recoveryOfRequestId: recovery?.snapshot.requestId,
        recoveryState: recovery ? "recovered" : "completed"
      });
      return result;
    } catch (error) {
      if (isAbortError(error) || activeAssistantRequestId !== requestId || controller.signal.aborted) return undefined;
      const classified = error instanceof DecisionAssistantStaleError
        ? runtimeError("stale", "stale_context", { requestId, turnId }, { recoverability: "regenerate_current" })
        : classifyRuntimeError(error, { requestId, turnId }, "unknown");
      const stale = classified.stage === "stale";
      const failure = recordRuntimeFailure("assistant_turn", turnId, classified);
      useRuntimeFailureStore.getState().protect(failure.failureKey, true);
      if (!markAssistantRequestTerminal(requestId)) return undefined;
      reportDecisionRuntimeFailure("proposal", classified, { revisionId: activeAssistantTurn?.baseline?.workingRevisionId });
      const failedSnapshot: FailedAssistantTurn = {
        turnId,
        requestId,
        message,
        failureKey: failure.failureKey,
        runtimeError: classified.snapshot(),
        recoveryState: stale ? "stale" : "failed",
        baseline: activeAssistantTurn?.baseline
      };
      set({
        proposal: undefined,
        proposalStatus: "error",
        interactionStatus: "error",
        activeRequestIdentity: undefined,
        proposalError: classified.safeMessage,
        modelUnavailable: classified.stage === "transport" || classified.stage === "response_decode" || classified.stage === "provider_schema",
        failedTurn: failedSnapshot,
        recoveryState: stale ? "stale" : "failed",
        retainedIntent: undefined,
        retainedIntentBaseline: undefined,
        retainedIntentRequirement: undefined,
        planningContinuation: undefined,
        planningContinuationBaseline: undefined,
        timeline: appendTimeline(get().timeline, {
          entryId: `${requestId}-error-entry`,
          kind: "error",
          role: "system",
          content: classified.safeMessage,
          createdAt: new Date().toISOString(),
          turnId,
          recoveryOfRequestId: recovery?.snapshot.requestId,
          requestId,
          durationMs: Math.max(0, performance.now() - requestStartedAt),
          failureCode: classified.code,
          recoverability: classified.recoverability
        })
      });
      reportAssistantLifecycle("request_failure", {
        turnId,
        requestId,
        recoveryOfRequestId: recovery?.snapshot.requestId,
        stage: classified.stage,
        code: classified.code,
        recoverability: classified.recoverability,
        recoveryState: stale ? "stale" : "failed"
      });
      return undefined;
    } finally {
      if (activeAssistantRequestId === requestId) {
        activeAssistantRequestId = undefined;
        activeAssistantIdentity = undefined;
        activeAssistantTurn = undefined;
        if (proposalController === controller) proposalController = undefined;
      }
    }
  },
  recoverFailedAssistant: async (input, mode) => {
    const snapshot = get().failedTurn;
    if (!snapshot) return undefined;
    if (snapshot.recoveryState === "retrying" || snapshot.recoveryState === "local_fallback_running") return undefined;
    if (recoveryActionsForFailure(snapshot).length === 0) return undefined;
    if (mode === "local" && !recoveryActionsForFailure(snapshot).includes("local_fallback")) return undefined;
    return get().requestAssistant(input, { mode, snapshot });
  },
  endCurrentGoal: async (input) => {
    activateAgent(input.project.id, input.designId);
    const controller = new AbortController();
    try {
      const bundle = await buildDecisionContext({
        project: input.project,
        placedUnits: input.placedUnits,
        workingRevisionId: input.workingRevisionId,
        designId: input.designId,
        selectedPlacementId: input.selectedPlacementId,
        selectedSpaceUnitId: input.selectedSpaceUnitId,
        analysisState: input.analysisState,
        signal: controller.signal
      });
      return await endCurrentGoalAgent({ context: bundle.context, contextFingerprint: bundle.contextFingerprint });
    } finally {
      controller.abort();
    }
  },
  planRetainedIntent: async (input) => {
    const state = get();
    const continuation = state.planningContinuation;
    const continuationBaseline = state.planningContinuationBaseline;
    if ((!continuation || !continuationBaseline) && (!state.retainedIntent || !state.retainedIntentBaseline || !state.retainedIntentRequirement)) {
      set({ interactionStatus: "error", proposalStatus: "error", proposalError: "当前没有可继续生成的调整目标。" });
      return undefined;
    }
    proposalController?.abort();
    proposalController = new AbortController();
    const controller = proposalController;
    const baseline = continuationBaseline ?? state.retainedIntentBaseline!;
    const continuationIdentity = continuation?.continuationId ?? baseline.requestId;
    useRuntimeFailureStore.getState().clear("continuation", continuationIdentity);
    activeAssistantIdentity = baseline;
    set({ interactionStatus: "planning", proposalStatus: "calculating", proposalError: undefined, proposal: undefined, continuationFailureKey: undefined });
    let stage: "context_build" | "planning" = "context_build";
    try {
      const bundle = await buildDecisionContext({
        project: input.project,
        placedUnits: input.placedUnits,
        workingRevisionId: input.workingRevisionId,
        designId: input.designId,
        selectedPlacementId: input.selectedPlacementId,
        selectedSpaceUnitId: input.selectedSpaceUnitId,
        analysisState: input.analysisState,
        signal: controller.signal
      });
      if (bundle.contextFingerprint !== baseline.contextFingerprint
        || input.project.id !== baseline.projectId
        || input.designId !== baseline.designId
        || input.workingRevisionId !== baseline.workingRevisionId
        || (input.isCurrent && !input.isCurrent())) {
        throw new DecisionAssistantStaleError();
      }
      const getCurrentIdentity = () => controller.signal.aborted
        || activeAssistantIdentity?.requestId !== baseline.requestId
        || (input.isCurrent && !input.isCurrent())
        ? undefined
        : activeAssistantIdentity;
      const plannerRequest = createPlannerRequest(input, bundle, baseline.requestId, new Date().toISOString(), controller);
      stage = "planning";
      const proposal = continuation
        ? await assistantSession.planContinuation({ continuation, plannerRequest, baseline, getCurrentIdentity })
        : await assistantSession.planRetainedIntent({
          intent: state.retainedIntent!,
          sourceRequirement: state.retainedIntentRequirement!,
          plannerRequest,
          baseline,
          getCurrentIdentity
        });
      set({
        proposal,
        proposalStatus: "ready",
        proposalError: undefined,
        repeatedCandidateNote: deriveRepeatedCandidateNote(proposal),
        interactionStatus: "ready",
        retainedIntent: undefined,
        retainedIntentBaseline: undefined,
        retainedIntentRequirement: undefined,
        planningContinuation: undefined,
        planningContinuationBaseline: undefined,
        continuationFailureKey: undefined
      });
      recordProposalProvenance(proposal.proposalId);
      return proposal;
    } catch (error) {
      if (isAbortError(error)) return undefined;
      const stale = error instanceof DecisionAssistantStaleError;
      const classified = stale
        ? runtimeError("stale", "stale_context", { requestId: baseline.requestId, turnId: continuationIdentity }, { recoverability: "regenerate_current", cause: error })
        : classifyRuntimeError(error, { requestId: baseline.requestId, turnId: continuationIdentity }, stage);
      const failure = recordRuntimeFailure("continuation", continuationIdentity, classified);
      reportDecisionRuntimeFailure("proposal", classified);
      set({
        proposal: undefined,
        proposalStatus: "error",
        interactionStatus: "error",
        proposalError: undefined,
        continuationFailureKey: failure.failureKey
        // The retained intent/continuation stay available so the panel can
        // offer "基于最新方案重新生成" instead of leaving the user with a
        // message and no button.
      });
      return undefined;
    }
  },
  regenerateRetainedFromCurrent: async (input) => {
    const state = get();
    const continuation = state.planningContinuation;
    const retained = state.retainedIntent;
    if ((!continuation || !state.planningContinuationBaseline) && (!retained || !state.retainedIntentBaseline || !state.retainedIntentRequirement)) {
      set({ interactionStatus: "error", proposalStatus: "error", proposalError: "当前没有可继续生成的调整目标。" });
      return undefined;
    }
    proposalController?.abort();
    proposalController = new AbortController();
    const controller = proposalController;
    const identity = continuation?.continuationId ?? state.retainedIntentBaseline!.requestId;
    useRuntimeFailureStore.getState().clear("continuation", identity);
    set({ interactionStatus: "planning", proposalStatus: "calculating", proposalError: undefined, proposal: undefined, continuationFailureKey: undefined });
    let stage: "context_build" | "planning" = "context_build";
    try {
      const bundle = await buildDecisionContext({
        project: input.project,
        placedUnits: input.placedUnits,
        workingRevisionId: input.workingRevisionId,
        designId: input.designId,
        selectedPlacementId: input.selectedPlacementId,
        selectedSpaceUnitId: input.selectedSpaceUnitId,
        analysisState: input.analysisState,
        signal: controller.signal
      });
      const baseline: DecisionAssistantRequestIdentity = {
        projectId: input.project.id,
        designId: input.designId,
        workingRevisionId: input.workingRevisionId,
        contextFingerprint: bundle.contextFingerprint,
        requestId: nextRequestId("regenerate-request", proposalSequence++)
      };
      activeAssistantIdentity = baseline;
      const getCurrentIdentity = () => controller.signal.aborted
        || activeAssistantIdentity?.requestId !== baseline.requestId
        || (input.isCurrent && !input.isCurrent())
        ? undefined
        : activeAssistantIdentity;
      const plannerRequest = createPlannerRequest(input, bundle, baseline.requestId, new Date().toISOString(), controller);
      stage = "planning";
      const proposal = continuation
        ? await assistantSession.planContinuation({ continuation, plannerRequest, baseline, getCurrentIdentity })
        : await assistantSession.planRetainedIntent({ intent: retained!, sourceRequirement: state.retainedIntentRequirement!, plannerRequest, baseline, getCurrentIdentity });
      set({
        proposal,
        proposalStatus: "ready",
        proposalError: undefined,
        repeatedCandidateNote: deriveRepeatedCandidateNote(proposal),
        interactionStatus: "ready",
        retainedIntent: undefined,
        retainedIntentBaseline: undefined,
        retainedIntentRequirement: undefined,
        planningContinuation: undefined,
        planningContinuationBaseline: undefined,
        continuationFailureKey: undefined
      });
      recordProposalProvenance(proposal.proposalId);
      return proposal;
    } catch (error) {
      if (isAbortError(error)) return undefined;
      const stale = error instanceof DecisionAssistantStaleError;
      const classified = stale
        ? runtimeError("stale", "stale_context", { requestId: identity, turnId: identity }, { recoverability: "regenerate_current", cause: error })
        : classifyRuntimeError(error, { requestId: identity, turnId: identity }, stage);
      const failure = recordRuntimeFailure("continuation", identity, classified);
      reportDecisionRuntimeFailure("proposal", classified);
      set({
        proposal: undefined,
        proposalStatus: "error",
        interactionStatus: "error",
        proposalError: undefined,
        continuationFailureKey: failure.failureKey
      });
      return undefined;
    }
  },
  requestInsight: async (project, input) => {
    insightController?.abort();
    insightController = new AbortController();
    const requestId = nextRequestId("insight-request", insightSequence++);
    const controller = insightController;
    set({ insightStatus: "calculating", insightError: undefined, insightRequestId: requestId, insightSourceRevisionId: input.sourceRevisionId, insightSourceTransactionId: input.triggerTransactionId ?? input.transaction.id });
    try {
      const before = await buildDecisionContext({
        project,
        placedUnits: input.beforePlacedUnits,
        workingRevisionId: input.beforeRevisionId ?? `${input.sourceRevisionId}:before`,
        designId: input.designId,
        analysisState: input.analysisState,
        selectedPlacementId: input.selectedPlacementId,
        selectedSpaceUnitId: input.selectedSpaceUnitId,
        signal: controller.signal
      });
      const after = await buildDecisionContext({
        project,
        placedUnits: input.afterPlacedUnits,
        workingRevisionId: input.sourceRevisionId,
        designId: input.designId,
        analysisState: input.analysisState,
        selectedPlacementId: input.selectedPlacementId,
        selectedSpaceUnitId: input.selectedSpaceUnitId,
        signal: controller.signal
      });
      const sourceContextFingerprint = input.sourceContextFingerprint ?? after.contextFingerprint;
      if (after.contextFingerprint !== sourceContextFingerprint) return;
      if (input.isCurrent && !input.isCurrent()) return;
      if (controller.signal.aborted || get().insightRequestId !== requestId) return;
      const insights = generateDecisionInsights({ before, after, transaction: input.transaction });
      if (input.isCurrent && !input.isCurrent()) return;
      const current = await buildDecisionContext({
        project,
        placedUnits: input.afterPlacedUnits,
        workingRevisionId: input.sourceRevisionId,
        designId: input.designId,
        analysisState: input.analysisState,
        selectedPlacementId: input.selectedPlacementId,
        selectedSpaceUnitId: input.selectedSpaceUnitId,
        signal: controller.signal
      });
      if (input.isCurrent && !input.isCurrent()) return;
      if (controller.signal.aborted || get().insightRequestId !== requestId || current.contextFingerprint !== after.contextFingerprint) return;
      const scoreChanges = decisionMetricScoreChanges(before.context, after.context);
      const metricChanges = current.context.metricCatalog
        .flatMap((entry) => {
          const change = scoreChanges[entry.metricId];
          if (!change || change.before === null || change.after === null) return [];
          return [{ metricId: entry.metricId, label: entry.businessName.zh, before: change.before, after: change.after, delta: change.delta, unit: "分" }];
        })
        .filter((item) => Math.abs(item.delta ?? 0) > 1e-9)
        .sort((left, right) => Math.abs(right.delta ?? 0) - Math.abs(left.delta ?? 0))
        .slice(0, 6);
      const overallChange = scoreChanges.overall;
      const lastLayoutChange: AssistantLayoutChangeRecord = {
        changeId: `layout-change-${requestId}`,
        transactionId: input.triggerTransactionId ?? input.transaction.id,
        transactionLabel: input.transaction.label,
        appliedAt: new Date().toISOString(),
        sourceRevisionId: input.sourceRevisionId,
        sourceContextFingerprint: current.contextFingerprint,
        overall: overallChange ? { before: overallChange.before, after: overallChange.after, delta: overallChange.delta, unit: "分" } : { before: null, after: null, delta: null, unit: "分" },
        metricChanges
      };
      set({
        insights: input.candidateReviewActive ? insights : insights,
        insightStatus: "ready",
        insightError: undefined,
        insightSourceRevisionId: input.sourceRevisionId,
        insightSourceContextFingerprint: current.contextFingerprint,
        insightSourceTransactionId: input.triggerTransactionId ?? input.transaction.id,
        lastLayoutChange,
        contextualPrompt: insights[0]?.suggestedIntent
          ? { triggerTransactionId: input.triggerTransactionId ?? input.transaction.id, text: insights[0].suggestedIntent }
          : get().contextualPrompt
      });
    } catch (error) {
      if (isAbortError(error)) return;
      if (get().insightRequestId !== requestId) return;
      reportDecisionRuntimeFailure("insight", error);
      const classified = classifyRuntimeError(error, { requestId, turnId: requestId }, "planning");
      set({ insightStatus: "error", insightError: classified.safeMessage });
    }
  }
}));
