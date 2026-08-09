"use client";

import { create } from "zustand";
import type { DecisionInsight, DecisionProposal, DecisionRequestEnvelope } from "@/domain/decision";
import type { SpatialAnalysisState } from "@/domain/design";
import type { LayoutTransaction } from "@/domain/layout";
import type { PlacedSpaceUnit, Project } from "@/domain/types";
import { buildDecisionContext } from "@/engines/decision-engine/context";
import { buildIntentTargetAggregate } from "@/engines/decision-engine/intent-target";
import { generateDecisionInsights } from "@/engines/decision-engine/insights";
import { LocalDecisionProvider, normalizeRequirement } from "@/engines/decision-engine/local-provider";
import { getDecisionCryptoReadiness } from "@/engines/decision-engine/fingerprint";
import { applyLayoutTransaction, createLayoutTransaction } from "@/engines/layout-operation-engine";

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
  isCurrent?: () => boolean;
};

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
  setProposalInput: (value: string) => void;
  clearProposal: () => void;
  restoreProposal: (proposal: DecisionProposal) => void;
  cancelProposal: () => void;
  invalidateForLayoutChange: () => void;
  requestProposal: (input: ProposalRequestInput) => Promise<DecisionProposal | undefined>;
  requestInsight: (project: Project, input: InsightRequestInput) => Promise<void>;
  clearInsights: () => void;
};

let insightSequence = 0;
let proposalSequence = 0;
let insightController: AbortController | undefined;
let proposalController: AbortController | undefined;
const provider = new LocalDecisionProvider();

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
  setProposalInput: (value) => set({ proposalInput: value }),
  clearProposal: () => set({ proposal: undefined, proposalStatus: "idle", proposalError: undefined }),
  restoreProposal: (proposal) => set({ proposal, proposalStatus: "ready", proposalError: undefined }),
  cancelProposal: () => { proposalController?.abort(); proposalController = undefined; set({ proposalStatus: "idle", proposalError: undefined, proposal: undefined }); },
  invalidateForLayoutChange: () => {
    proposalController?.abort();
    insightController?.abort();
    proposalController = undefined;
    insightController = undefined;
    set({ insights: [], insightStatus: "idle", insightError: undefined, insightRequestId: undefined, insightSourceRevisionId: undefined, insightSourceContextFingerprint: undefined, insightSourceTransactionId: undefined, proposal: undefined, proposalStatus: "idle", proposalError: undefined });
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
