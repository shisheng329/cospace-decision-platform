"use client";

import { create } from "zustand";
import type { DecisionContextBundle, DecisionInsight, DecisionProposal, DecisionRequestEnvelope } from "@/domain/decision";
import type {
  AssistantDecisionResponse,
  AssistantLocale,
  DecisionAssistantRequestEnvelope,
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
import { LocalDecisionProvider, normalizeRequirement } from "@/engines/decision-engine/local-provider";
import { getDecisionCryptoReadiness } from "@/engines/decision-engine/fingerprint";
import { applyLayoutTransaction, createLayoutTransaction } from "@/engines/layout-operation-engine";
import { buildDeepSeekSemanticContext } from "@/engines/decision-engine/semantic-context";
import { RemoteDecisionLanguageInterpreter, DecisionLanguageInterpreterError } from "@/engines/decision-engine/language-interpreter";
import {
  DecisionAssistantSession,
  DecisionAssistantStaleError,
  decisionEvaluationDeltas,
  type DecisionAssistantRequestIdentity,
  type DecisionAssistantSessionResult
} from "@/engines/decision-engine/assistant-session";
import { appendConversationExchange } from "@/engines/decision-engine/conversation-policy";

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
  isCurrent?: () => boolean;
};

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
  interpreterMode: "natural" | "basic";
  interactionStatus: AssistantInteractionStatus;
  assistantResponse?: AssistantDecisionResponse;
  assistantEvidenceCatalog: DecisionEvidenceCatalogItem[];
  conversation: DecisionConversationMessage[];
  retainedIntent?: DecisionIntent;
  retainedIntentBaseline?: DecisionAssistantRequestIdentity;
  retainedIntentRequirement?: string;
  destructiveIntentState?: DestructiveIntentState;
  modelUnavailable: boolean;
  setProposalInput: (value: string) => void;
  setInterpreterMode: (mode: "natural" | "basic") => void;
  clearConversation: () => void;
  clearProposal: () => void;
  restoreProposal: (proposal: DecisionProposal) => void;
  cancelProposal: () => void;
  invalidateForLayoutChange: () => void;
  requestProposal: (input: ProposalRequestInput) => Promise<DecisionProposal | undefined>;
  requestAssistant: (input: ProposalRequestInput) => Promise<DecisionAssistantSessionResult | undefined>;
  planRetainedIntent: (input: ProposalRequestInput) => Promise<DecisionProposal | undefined>;
  requestInsight: (project: Project, input: InsightRequestInput) => Promise<void>;
  clearInsights: () => void;
};

let insightSequence = 0;
let proposalSequence = 0;
let insightController: AbortController | undefined;
let proposalController: AbortController | undefined;
const provider = new LocalDecisionProvider();
const assistantSession = new DecisionAssistantSession(new RemoteDecisionLanguageInterpreter());
let activeAssistantIdentity: DecisionAssistantRequestIdentity | undefined;

function nextRequestId(prefix: string, sequence: number) {
  return `${prefix}-${sequence + 1}`;
}

function isAbortError(error: unknown) {
  return error instanceof DOMException && error.name === "AbortError";
}

function reportDecisionRuntimeFailure(phase: "context" | "proposal" | "insight", error: unknown) {
  if (process.env.NODE_ENV === "production") return;
  console.warn("[decision-runtime]", {
    phase,
    readiness: getDecisionCryptoReadiness(),
    errorName: error instanceof Error ? error.name : "UnknownError",
    errorMessage: error instanceof Error ? error.message : String(error)
  });
}

function productFailureMessage(phase: "proposal" | "insight") {
  return phase === "proposal"
    ? "\u6682\u65f6\u65e0\u6cd5\u751f\u6210\u53ef\u6267\u884c\u5efa\u8bae\uff0c\u8bf7\u68c0\u67e5\u5f53\u524d\u5e03\u5c40\u540e\u91cd\u8bd5\u3002"
    : "\u5f53\u524d\u5e03\u5c40\u7684\u53cd\u9988\u6682\u65f6\u4e0d\u53ef\u7528\uff0c\u8bf7\u7a0d\u540e\u91cd\u8bd5\u3002";
}

function createPlannerRequest(input: ProposalRequestInput, bundle: DecisionContextBundle, requestId: string, requestedAt: string, controller: AbortController): DecisionRequestEnvelope {
  return {
    requestId,
    requestedAt,
    signal: controller.signal,
    input: { context: bundle.context, normalizedRequirement: "structured-intent" },
    evaluateCandidate: async (operation, targetRegion) => {
      const applied = applyLayoutTransaction(input.project, input.placedUnits, createLayoutTransaction("Evaluate decision candidate", [operation], "candidate"));
      if (!applied.ok) return { valid: false, globalDeltas: {}, targetDeltas: {}, scoreDeltas: {} };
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
      return { valid: true, globalDeltas, targetDeltas, scoreDeltas: decisionEvaluationDeltas(bundle.context, projected.context) };
    }
  };
}

function assistantMessage(response: AssistantDecisionResponse) {
  return response.message.slice(0, 1000);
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
  interpreterMode: "natural",
  interactionStatus: "idle",
  assistantResponse: undefined,
  assistantEvidenceCatalog: [],
  conversation: [],
  retainedIntent: undefined,
  retainedIntentBaseline: undefined,
  retainedIntentRequirement: undefined,
  destructiveIntentState: undefined,
  modelUnavailable: false,
  setProposalInput: (value) => set({ proposalInput: value }),
  setInterpreterMode: (mode) => set({ interpreterMode: mode, modelUnavailable: false, proposalError: undefined }),
  clearConversation: () => {
    proposalController?.abort();
    proposalController = undefined;
    activeAssistantIdentity = undefined;
    set({
      assistantResponse: undefined,
      assistantEvidenceCatalog: [],
      conversation: [],
      retainedIntent: undefined,
      retainedIntentBaseline: undefined,
      retainedIntentRequirement: undefined,
      destructiveIntentState: undefined,
      modelUnavailable: false,
      interactionStatus: "idle",
      proposal: undefined,
      proposalStatus: "idle",
      proposalError: undefined
    });
  },
  clearProposal: () => set({ proposal: undefined, proposalStatus: "idle", proposalError: undefined }),
  restoreProposal: (proposal) => set({ proposal, proposalStatus: "ready", proposalError: undefined }),
  cancelProposal: () => {
    proposalController?.abort();
    proposalController = undefined;
    activeAssistantIdentity = undefined;
    set({
      proposalStatus: "idle",
      proposalError: undefined,
      proposal: undefined,
      interactionStatus: "idle",
      retainedIntent: undefined,
      retainedIntentBaseline: undefined,
      retainedIntentRequirement: undefined,
      destructiveIntentState: undefined
    });
  },
  invalidateForLayoutChange: () => {
    const assistantRequestWasActive = get().interactionStatus === "interpreting" || get().interactionStatus === "planning";
    proposalController?.abort();
    insightController?.abort();
    proposalController = undefined;
    insightController = undefined;
    activeAssistantIdentity = undefined;
    set({
      insights: [],
      insightStatus: "idle",
      insightError: undefined,
      insightRequestId: undefined,
      insightSourceRevisionId: undefined,
      insightSourceContextFingerprint: undefined,
      insightSourceTransactionId: undefined,
      proposal: undefined,
      proposalStatus: assistantRequestWasActive ? "error" : "idle",
      proposalError: assistantRequestWasActive ? "方案已更新，请重新生成建议。" : undefined,
      interactionStatus: assistantRequestWasActive ? "error" : "idle",
      assistantResponse: undefined,
      assistantEvidenceCatalog: [],
      retainedIntent: undefined,
      retainedIntentBaseline: undefined,
      retainedIntentRequirement: undefined,
      destructiveIntentState: undefined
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
      const proposal = await provider.generate(request);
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
  requestAssistant: async (input) => {
    proposalController?.abort();
    proposalController = new AbortController();
    const controller = proposalController;
    const requestId = nextRequestId("assistant-request", proposalSequence++);
    const requestedAt = new Date().toISOString();
    const message = get().proposalInput.trim().slice(0, 2000);
    if (!message) {
      set({ interactionStatus: "error", proposalStatus: "error", proposalError: "请描述你想了解或调整的空间问题。" });
      return undefined;
    }
    set({
      interactionStatus: get().interpreterMode === "natural" ? "interpreting" : "planning",
      proposalStatus: "calculating",
      proposalError: undefined,
      proposal: undefined,
      assistantResponse: undefined,
      assistantEvidenceCatalog: [],
      modelUnavailable: false
    });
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
      if (controller.signal.aborted || (input.isCurrent && !input.isCurrent())) return undefined;
      const semanticContext = buildDeepSeekSemanticContext({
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
        requestId,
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
      const getCurrentIdentity = () => controller.signal.aborted
        || activeAssistantIdentity?.requestId !== requestId
        || (input.isCurrent && !input.isCurrent())
        ? undefined
        : activeAssistantIdentity;
      const plannerRequest = createPlannerRequest(input, bundle, requestId, requestedAt, controller);
      let result: DecisionAssistantSessionResult;
      if (get().interpreterMode === "basic") {
        const localProposal = await provider.generate({
          ...plannerRequest,
          input: { context: bundle.context, normalizedRequirement: normalizeRequirement(message) }
        });
        const response: AssistantDecisionResponse = localProposal.operations.length > 0
          ? { type: "answer", message: localProposal.summary, evidenceRefs: [], claims: [] }
          : localProposal.issues.length > 0
            ? { type: "clarification", message: localProposal.issues[0]?.message ?? localProposal.rationale, missingFields: [], assumptions: [] }
            : { type: "answer", message: localProposal.rationale, evidenceRefs: [], claims: [] };
        result = { response, proposal: localProposal.operations.length > 0 ? localProposal : undefined };
      } else {
        result = await assistantSession.interpretAndMaybePlan({
          assistantRequest,
          plannerRequest,
          userTurnId: `${requestId}-user`,
          previousDestructiveIntentState: get().destructiveIntentState,
          getCurrentIdentity
        });
      }
      if (!getCurrentIdentity()) throw new DecisionAssistantStaleError();
      const conversation = appendConversationExchange(
        get().conversation,
        { turnId: `${requestId}-user`, role: "user", content: message },
        { turnId: `${requestId}-assistant`, role: "assistant", content: assistantMessage(result.response) }
      );
      set({
        assistantResponse: result.response,
        assistantEvidenceCatalog: semanticContext.evidenceCatalog,
        conversation,
        proposal: result.proposal,
        proposalStatus: result.proposal ? "ready" : "idle",
        proposalError: undefined,
        interactionStatus: "ready",
        retainedIntent: result.retainedIntent,
        retainedIntentBaseline: result.retainedIntent ? baseline : undefined,
        retainedIntentRequirement: result.retainedIntent ? message : undefined,
        destructiveIntentState: result.destructiveIntentState,
        modelUnavailable: false
      });
      return result;
    } catch (error) {
      if (isAbortError(error)) return undefined;
      const stale = error instanceof DecisionAssistantStaleError;
      const unavailable = error instanceof DecisionLanguageInterpreterError;
      if (!stale && !unavailable) reportDecisionRuntimeFailure("proposal", error);
      set({
        proposal: undefined,
        proposalStatus: "error",
        interactionStatus: "error",
        proposalError: stale ? "方案已更新，请重新生成建议。" : unavailable ? error.message : productFailureMessage("proposal"),
        modelUnavailable: unavailable,
        retainedIntent: undefined,
        retainedIntentBaseline: undefined,
        retainedIntentRequirement: undefined
      });
      return undefined;
    }
  },
  planRetainedIntent: async (input) => {
    const state = get();
    if (!state.retainedIntent || !state.retainedIntentBaseline || !state.retainedIntentRequirement) {
      set({ interactionStatus: "error", proposalStatus: "error", proposalError: "当前没有可继续生成的调整目标。" });
      return undefined;
    }
    proposalController?.abort();
    proposalController = new AbortController();
    const controller = proposalController;
    const baseline = state.retainedIntentBaseline;
    activeAssistantIdentity = baseline;
    set({ interactionStatus: "planning", proposalStatus: "calculating", proposalError: undefined, proposal: undefined });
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
      const proposal = await assistantSession.planRetainedIntent({
        intent: state.retainedIntent,
        sourceRequirement: state.retainedIntentRequirement,
        plannerRequest,
        baseline,
        getCurrentIdentity
      });
      set({
        proposal,
        proposalStatus: "ready",
        proposalError: undefined,
        interactionStatus: "ready",
        retainedIntent: undefined,
        retainedIntentBaseline: undefined,
        retainedIntentRequirement: undefined
      });
      return proposal;
    } catch (error) {
      if (isAbortError(error)) return undefined;
      const stale = error instanceof DecisionAssistantStaleError;
      if (!stale) reportDecisionRuntimeFailure("proposal", error);
      set({
        proposal: undefined,
        proposalStatus: "error",
        interactionStatus: "error",
        proposalError: stale ? "方案已更新，请重新生成建议。" : productFailureMessage("proposal"),
        retainedIntent: undefined,
        retainedIntentBaseline: undefined,
        retainedIntentRequirement: undefined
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
      set({
        insights: input.candidateReviewActive ? insights : insights,
        insightStatus: "ready",
        insightError: undefined,
        insightSourceRevisionId: input.sourceRevisionId,
        insightSourceContextFingerprint: current.contextFingerprint,
        insightSourceTransactionId: input.triggerTransactionId ?? input.transaction.id
      });
    } catch (error) {
      if (isAbortError(error)) return;
      if (get().insightRequestId !== requestId) return;
      reportDecisionRuntimeFailure("insight", error);
      set({ insightStatus: "error", insightError: productFailureMessage("insight") });
    }
  }
}));
