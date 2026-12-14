"use client";

import { create } from "zustand";
import { defaultSpatialAnalysisParameters } from "@/domain/spatial-analysis";
import type { CandidateLayout, DesignVersion, SpatialAnalysisState } from "@/domain/design";
import type { DecisionProposal } from "@/domain/decision";
import type { LayoutOperationStatus, LayoutTransaction } from "@/domain/layout";
import type {
  EvaluationLayerResult,
  EvaluationResult,
  PlacedSpaceUnit,
  Project,
  SpaceUnit,
  VisibilityProbe,
  VisibilityProbeStatus,
  ViewMode
} from "@/domain/types";
import { candidateOperationStatus, isActiveCandidate, nextCandidateUpdatedAt, normalizeCandidate, revalidateCandidate } from "@/engines/candidate-layout-engine";
import { buildEvaluationContext } from "@/engines/evaluation-context";
import { getRotatedFootprintCells } from "@/engines/geometry-engine";
import { offsetPlacement, rotatePlacementAroundCenter } from "@/engines/grid-edit-engine";
import { LegacySnapshotHistory, OperationHistory } from "@/engines/layout-history";
import {
  hydratePlacementInstanceNumbers,
  mergePlacementCounters,
  reservePlacementInstanceNumber
} from "@/engines/placement-code-engine";
import {
  applyLayoutTransaction,
  createLayoutTransaction,
  invertLayoutTransaction,
  placementEquals,
  makeLayoutOperationId
} from "@/engines/layout-operation-engine";
import { evaluateLayoutBundle } from "@/engines/scoring-engine/platform-v2";
import { analyzeVisibilityProbe, createDefaultVisibilityProbe, validateVisibilityProbe } from "@/engines/visibility-analysis-engine";
import { resolveGridSurface } from "@/engines/grid-surface-engine";
import { LocalStorageAnalysisRepository, LocalStorageDesignRepository } from "@/repositories";
import type { CoordinatedWorkingCommitResult } from "@/repositories/local-storage/LocalStorageDesignRepository";
import { buildDecisionContext } from "@/engines/decision-engine/context";
import { useDecisionAssistantStore } from "./decision-assistant-store";
import { recordStudyEvent, recordStudyLayoutTransaction, recordStudyPostAiManualChange, useStudyStore } from "@/features/study/study-store";
import { closeStudyEvidence, openStudyEvidence } from "@/features/study/study-view-lifecycle";
import type { AnalysisAuxiliaryVisibility, PrimaryAnalysisLayer } from "@/repositories";
import { isEvaluationLayerAvailable } from "./Layers/layer-availability";
import { immutableProposalSnapshot, registerCandidatePlanningGateClearer, type CandidateDomainStatus, type CandidatePlanningGate, type CandidatePlanningGateLease } from "./candidate-planning-gate";
import {
  acceptAllCandidateOperationsAction,
  acceptCandidateOperationAction,
  acceptCandidateOperationActionAsync,
  acceptCandidateOptionActionAsync,
  acceptAllCandidateOperationsActionAsync,
  createDemoCandidateAction,
  createDecisionCandidateAction, createDecisionCandidateActionDetailed,
  rejectCandidateAction,
  rejectCandidateOperationAction,
  refreshRemainingCandidateOptionsActionAsync,
  replaceDecisionCandidateAction,
  replaceDecisionCandidateActionDetailed,
  createRestoreTransaction
} from "./p0b-actions";
import { getCurrentGoalSetVersion, observeStudioCandidate, revalidateAgent, resolveProposalProvenance } from "./agent-runtime-bridge";

type ContextMenuState =
  | { visible: false }
  | { visible: true; x: number; y: number; placedId?: string; cell?: { row: number; col: number } };

type EvaluationStatus = "idle" | "calculating" | "partial" | "complete" | "failed";
type CanvasInteractionMode = "select" | "place_unit" | "visibility_probe_create" | "visibility_probe_edit" | "candidate_review";

type StudioState = {
  selectedSpaceUnitId?: string;
  selectedPlacedId?: string;
  canvasInteractionMode: CanvasInteractionMode;
  placedUnits: PlacedSpaceUnit[];
  nextInstanceNumberBySpaceUnitId: Record<string, number>;
  viewMode: ViewMode;
  rotationMode: boolean;
  viewportScale: number;
  viewportResetToken: number;
  activeAnalysisLayer?: PrimaryAnalysisLayer;
  analysisOpacity: number;
  analysisAuxiliary: AnalysisAuxiliaryVisibility;
  visibilityProbe?: VisibilityProbe;
  visibilityProbes: VisibilityProbe[];
  activeProbeId?: string;
  visibilityProbeDraft?: VisibilityProbe;
  visibilityPreviewResult?: EvaluationLayerResult;
  probeDraftValid?: boolean;
  visibilityProbeMode: "idle" | "selecting" | "editing";
  spatialAnalysisParameters: SpatialAnalysisState["spatialAnalysisParameters"];
  probeError?: string;
  evaluationResult?: EvaluationResult;
  environmentLayers: EvaluationLayerResult[];
  evaluationStatus: EvaluationStatus;
  evaluationRevision: number;
  evaluationError?: string;
  activeLayoutId?: string;
  workingRevisionId?: string;
  candidate?: CandidateLayout;
  candidatePreviewOpen: boolean;
  contextMenu: ContextMenuState;
  hoveredCandidateOperationId?: string;
  focusedCandidateOptionId?: string;
  candidateRefreshStatus: "idle" | "refreshing" | "failed";
  candidateRefreshRequestId?: string;
  candidatePlanningGate?: CandidatePlanningGate;
  clipboardPlacedUnit?: PlacedSpaceUnit;
  canUndo: boolean;
  canRedo: boolean;
  historyDepth: number;
  lastOperationStatus: LayoutOperationStatus;
  setInitialLayout: (project: Project, initialPlacedUnits?: PlacedSpaceUnit[], activeLayoutId?: string, workingRevisionId?: string, candidate?: CandidateLayout, nextInstanceNumberBySpaceUnitId?: Record<string, number>, analysisState?: SpatialAnalysisState) => void;
  setVersionContext: (activeLayoutId: string, workingRevisionId: string, placedUnits?: PlacedSpaceUnit[], nextInstanceNumberBySpaceUnitId?: Record<string, number>, savedCandidate?: CandidateLayout) => void;
  ensureWorkingRevision: (project: Project) => string | undefined;
  selectSpaceUnit: (spaceUnitId?: string) => void;
  selectPlacedUnit: (placedId?: string) => void;
  setCanvasInteractionMode: (mode: CanvasInteractionMode) => void;
  executeTransaction: (project: Project, transaction: LayoutTransaction, selectedPlacedId?: string, candidate?: CandidateLayout, revisionId?: string) => LayoutOperationStatus;
  placeSpaceUnit: (project: Project, row: number, col: number) => LayoutOperationStatus;
  movePlacedSpaceUnit: (project: Project, placedId: string, row: number, col: number) => LayoutOperationStatus;
  rotateSelectedSpaceUnit: (project: Project) => LayoutOperationStatus;
  deleteSelectedSpaceUnit: (project: Project) => LayoutOperationStatus;
  toggleSelectedLock: (project: Project) => LayoutOperationStatus;
  copySelectedSpaceUnit: () => void;
  pasteCopiedSpaceUnit: (project: Project, cell?: { row: number; col: number }) => LayoutOperationStatus;
  duplicateSelectedSpaceUnit: (project: Project) => LayoutOperationStatus;
  undo: (project: Project) => void;
  redo: (project: Project) => void;
  setViewMode: (viewMode: ViewMode) => void;
  toggleRotationMode: () => void;
  setViewportScale: (scale: number) => void;
  resetViewportScale: () => void;
  setActiveAnalysisLayer: (project: Project, layerId?: PrimaryAnalysisLayer) => void;
  setAnalysisOpacity: (project: Project, opacity: number) => void;
  toggleAnalysisAuxiliary: (project: Project, key: keyof AnalysisAuxiliaryVisibility) => void;
  selectVisibilityProbeCell: (project: Project, row: number, col: number) => void;
  updateVisibilityProbeDraft: (project: Project, patch: Partial<VisibilityProbe>) => void;
  moveVisibilityProbeDraft: (project: Project, row: number, col: number) => void;
  confirmVisibilityProbe: (project: Project) => void;
  editVisibilityProbe: () => void;
  createVisibilityProbe: () => void;
  activateVisibilityProbe: (project: Project, probeId: string) => void;
  cancelVisibilityProbeEdit: () => void;
  deleteVisibilityProbe: (project: Project) => void;
  setContextMenu: (contextMenu: ContextMenuState) => void;
  setHoveredCandidateOperationId: (operationId?: string) => void;
  setFocusedCandidateOptionId: (optionId?: string) => void;
  recompute: (project: Project) => void;
  createDemoCandidate: (project: Project) => LayoutOperationStatus;
  createDecisionCandidate: (project: Project, proposal: DecisionProposal) => LayoutOperationStatus;
  createDecisionCandidateDetailed: (project: Project, proposal: DecisionProposal) => import("./p0b-actions").DecisionCandidateActionResult;
  replaceDecisionCandidate: (project: Project, proposal: DecisionProposal) => LayoutOperationStatus;
  replaceDecisionCandidateDetailed: (project: Project, proposal: DecisionProposal) => import("./p0b-actions").DecisionCandidateActionResult;
  acceptCandidateOperation: (project: Project, operationId: string) => CandidateDomainStatus;
  acceptCandidateOperationAsync: (project: Project, operationId: string) => Promise<import("./p0b-actions").CandidateCommandResult>;
  acceptCandidateOptionAsync: (project: Project, optionId: string) => Promise<import("./p0b-actions").CandidateCommandResult>;
  refreshCandidateOptionsAsync: (project: Project) => Promise<import("./p0b-actions").CandidateCommandResult>;
  acceptAllCandidateOperationsAsync: (project: Project) => Promise<import("./p0b-actions").CandidateCommandResult>;
  acceptAllCandidateOperations: (project: Project) => CandidateDomainStatus;
  rejectCandidateOperation: (project: Project, operationId: string) => CandidateDomainStatus;
  rejectCandidate: () => CandidateDomainStatus;
  resumeCandidateReview: () => void;
  exitCandidatePreview: () => void;
  restoreDesignVersion: (project: Project, version: DesignVersion) => LayoutOperationStatus;
  beginCandidatePlanningGate: (assistantOperationId: string) => CandidatePlanningGateLease | undefined;
  resolveCandidatePlanningTurn: (lease: CandidatePlanningGateLease, outcome: "ordinary" | "turn_failed" | "planning_blocked" | "cancelled") => void;
  stageCandidateReplacement: (lease: CandidatePlanningGateLease, proposal: DecisionProposal) => boolean;
  cancelPendingCandidateReplacement: (gateId: string) => void;
  clearCandidatePlanningGate: () => void;
  confirmCandidateReplacement: (project: Project, gateId: string) => Promise<import("./p0b-actions").DecisionCandidateActionResult | undefined>;
  isCandidateMutationBlocked: () => boolean;
};

function hydrateAnalysisState(state: SpatialAnalysisState, layer?: PrimaryAnalysisLayer) {
  const { visibilityProbes, spatialAnalysisParameters } = structuredClone(state);
  const visibilityProbe = visibilityProbes.find(probe => probe.id === state.activeProbeId) ?? visibilityProbes[0];
  const visibilityProbeMode: StudioState["visibilityProbeMode"] = layer === "visibility" && !visibilityProbe ? "selecting" : "idle";
  return {
    visibilityProbes, visibilityProbe, activeProbeId: visibilityProbe?.id, spatialAnalysisParameters,
    canvasInteractionMode: visibilityProbeMode === "selecting" ? "visibility_probe_create" as const : "select" as const,
    visibilityProbeMode, visibilityProbeDraft: undefined, visibilityPreviewResult: undefined,
    probeDraftValid: undefined, probeError: undefined
  };
}

function resolveProbeDraftStatus(project: Project, placedUnits: PlacedSpaceUnit[], probe: VisibilityProbe): { status: VisibilityProbeStatus; error?: string } {
  const errors = validateVisibilityProbe(project, placedUnits, probe);
  if (errors.length === 0) return { status: "valid" };
  if (errors.includes("PROBE_CELL_OCCUPIED")) return { status: "invalid_occupied", error: "视点位置已被占用，请移动视点。" };
  const surface = resolveGridSurface(project).find((cell) => cell.row === probe.row && cell.col === probe.col);
  if (!surface || surface.surface === "outside") return { status: "invalid_outside", error: "视点必须位于场地内。" };
  if (surface.surface === "restricted" || !surface.probeAllowed) return { status: "invalid_restricted", error: "此网格不允许设置视点。" };
  return { status: "invalid_restricted", error: errors[0] };
}

const evaluationDebounceMs = 150;
const operationHistory = new OperationHistory();
const legacySnapshotHistory = new LegacySnapshotHistory();
let evaluationTimer: ReturnType<typeof setTimeout> | undefined;
let latestEvaluationRunId = 0;
let candidatePlanningGateSequence = 0;

function cancelEvaluationForEmptyLayout(project: Project) {
  latestEvaluationRunId += 1;
  if (evaluationTimer) {
    clearTimeout(evaluationTimer);
    evaluationTimer = undefined;
  }
  const probe = useStudioStore.getState().visibilityProbe;
  useStudioStore.setState({
    evaluationResult: undefined,
    environmentLayers: probe ? [analyzeVisibilityProbe(project, [], probe)] : [],
    evaluationStatus: "idle",
    evaluationRevision: latestEvaluationRunId,
    evaluationError: undefined
  });
}

function scheduleEvaluation(project: Project, placedUnits: PlacedSpaceUnit[]) {
  if (placedUnits.length === 0) {
    cancelEvaluationForEmptyLayout(project);
    return;
  }
  const runId = ++latestEvaluationRunId;
  if (evaluationTimer) clearTimeout(evaluationTimer);
  useStudioStore.setState({
    evaluationResult: undefined,
    evaluationStatus: "calculating",
    evaluationRevision: runId,
    evaluationError: undefined
  });
  evaluationTimer = setTimeout(() => {
    evaluationTimer = undefined;
    try {
      const context = buildEvaluationContext(project, { placedUnits });
      const bundle = evaluateLayoutBundle(context, project.scoringRuleSet, project.scoringTargets, runId);
      if (runId !== latestEvaluationRunId) return;
      const currentProbe = useStudioStore.getState().visibilityProbe;
      useStudioStore.setState({
        evaluationResult: bundle.evaluationResult,
        environmentLayers: currentProbe
          ? replaceVisibilityResult(project, placedUnits, currentProbe, bundle.environmentLayers)
          : bundle.environmentLayers,
        evaluationStatus: bundle.evaluationResult.completion.completedIndicators === 12 && bundle.evaluationResult.overallScore !== null ? "complete" : "partial",
        evaluationError: undefined
      });
    } catch (error) {
      if (runId !== latestEvaluationRunId) return;
      useStudioStore.setState({
        evaluationResult: undefined,
        environmentLayers: [],
        evaluationStatus: "failed",
        evaluationError: error instanceof Error ? error.message : "Unknown evaluation error"
      });
    }
  }, evaluationDebounceMs);
}

function persistWorkingRevisionAnalysisState(project: Project) {
  const state = useStudioStore.getState();
  const repository = new LocalStorageDesignRepository();
  const design = state.activeLayoutId ? repository.getDesignRecord(state.activeLayoutId) : undefined;
  const revision = repository.saveWorkingRevision({
    projectId: project.id,
    designId: state.activeLayoutId,
    baseVersionId: design?.currentVersionId,
    placedUnits: state.placedUnits,
    analysisState: {
      visibilityProbes: state.visibilityProbes,
      activeProbeId: state.activeProbeId,
      spatialAnalysisParameters: state.spatialAnalysisParameters
    }
  });
  useDecisionAssistantStore.getState().invalidateForLayoutChange();
  useStudioStore.setState({ workingRevisionId: revision.id });
  refreshGoalWithoutInsight(project);
}

function persistAnalysisPreferences(project: Project) {
  const state = useStudioStore.getState();
  new LocalStorageAnalysisRepository().save({
    schemaVersion: "1.1.0",
    projectId: project.id,
    activeLayer: state.activeAnalysisLayer,
    opacity: state.analysisOpacity,
    auxiliary: state.analysisAuxiliary,
    visibilityProbes: state.visibilityProbes,
    activeProbeId: state.activeProbeId,
    spatialAnalysisParameters: state.spatialAnalysisParameters
  });
}

function replaceVisibilityResult(project: Project, placedUnits: PlacedSpaceUnit[], probe?: VisibilityProbe, layers = useStudioStore.getState().environmentLayers) {
  const base = layers.filter((layer) => layer.layerId !== "visibility");
  return probe ? [...base, analyzeVisibilityProbe(project, placedUnits, probe)] : base;
}

function clampScale(scale: number) {
  return Math.max(0.6, Math.min(1.8, scale));
}

function findUnit(project: Project, placed: PlacedSpaceUnit | undefined) {
  return project.spaceUnits.find((unit) => unit.id === placed?.spaceUnitId);
}

function makePlacedId(prefix: string, unitId: string) {
  return `${prefix}-${unitId}-${Date.now()}-${Math.round(Math.random() * 10000)}`;
}

function historyState() {
  const adaptersAgree = operationHistory.canUndo === legacySnapshotHistory.canUndo
    && operationHistory.canRedo === legacySnapshotHistory.canRedo
    && operationHistory.depth === legacySnapshotHistory.depth;
  return {
    canUndo: operationHistory.canUndo,
    canRedo: operationHistory.canRedo,
    historyDepth: adaptersAgree ? operationHistory.depth : legacySnapshotHistory.depth
  };
}

function layoutsEqual(left: PlacedSpaceUnit[], right: PlacedSpaceUnit[]) {
  return left.length === right.length && left.every((placement, index) => {
    const other = right[index];
    return other
      && placement.id === other.id
      && placement.spaceUnitId === other.spaceUnitId
      && placement.row === other.row
      && placement.col === other.col
      && placement.rotationDeg === other.rotationDeg
      && Boolean(placement.locked) === Boolean(other.locked);
  });
}

function markCandidateStaleForExternalChange(candidate: CandidateLayout | undefined) {
  if (!candidate || !["pending", "partially_accepted"].includes(candidate.status)) return candidate;
  return { ...normalizeCandidate(candidate), status: "stale" as const, updatedAt: nextCandidateUpdatedAt(candidate.updatedAt) };
}

function candidateForIndependentLayoutChange(candidate: CandidateLayout | undefined): CandidateLayout | null | undefined {
  if (!candidate) return undefined;
  return isActiveCandidate(candidate) ? markCandidateStaleForExternalChange(candidate) : null;
}
function applyHistoryStep(direction: "undo" | "redo", project: Project) {
  if (useStudyStore.getState().transitioning) {
    void recordStudyEvent("layout.operation_rejected", { source: "user", operation: direction, reason: "study_transition_locked" }, useStudioStore.getState().workingRevisionId);
    return;
  }
  const beforeState = useStudioStore.getState();
  const current = beforeState.placedUnits;
  const operationSnapshot = operationHistory.snapshot();
  const legacySnapshot = legacySnapshotHistory.snapshot();
  const operationStep = direction === "undo" ? operationHistory.undo(current) : operationHistory.redo(current);
  const legacyStep = direction === "undo" ? legacySnapshotHistory.undo(current) : legacySnapshotHistory.redo(current);
  if (!operationStep || !legacyStep) {
    operationHistory.restore(operationSnapshot);
    legacySnapshotHistory.restore(legacySnapshot);
    return;
  }
  const placedUnits = layoutsEqual(operationStep.placedUnits, legacyStep.placedUnits)
    ? operationStep.placedUnits
    : legacyStep.placedUnits;
  const staleCandidate = candidateForIndependentLayoutChange(beforeState.candidate);
  let committed: ReturnType<typeof persistWorkingRevisionAfterOperation>;
  try {
    committed = persistWorkingRevisionAfterOperation(project, placedUnits, { candidate: staleCandidate });
  } catch {
    operationHistory.restore(operationSnapshot);
    legacySnapshotHistory.restore(legacySnapshot);
    useStudioStore.setState({ lastOperationStatus: "invalid_transaction" });
    void recordStudyEvent(direction === "undo" ? "layout.undo" : "layout.redo", {
      transactionId: operationStep.transaction.id,
      status: "invalid_transaction"
    }, beforeState.workingRevisionId);
    return;
  }
  const committedPlacedUnits = committed.revision.placedUnits;
  const committedCandidate = staleCandidate === null ? undefined : committed.candidate ?? staleCandidate;
  useDecisionAssistantStore.getState().invalidateForLayoutChange();
  useStudioStore.setState({
    placedUnits: committedPlacedUnits,
    candidate: committedCandidate,
    nextInstanceNumberBySpaceUnitId: committed.nextInstanceNumberBySpaceUnitId,
    workingRevisionId: committed.revision.id,
    selectedPlacedId: undefined,
    selectedSpaceUnitId: undefined,
    canvasInteractionMode: "select",
    contextMenu: { visible: false },
    lastOperationStatus: layoutsEqual(operationStep.placedUnits, legacyStep.placedUnits) ? "valid" : "invalid_transaction",
    ...historyState()
  });
  scheduleEvaluation(project, committedPlacedUnits);
  if (operationStep.transaction.operations.some((operation) => operation.kind !== "set-locked")) {
    const applied = direction === "undo" ? invertLayoutTransaction(operationStep.transaction) : operationStep.transaction;
    triggerDecisionInsight(project, current, committedPlacedUnits, { ...applied, id: `${operationStep.transaction.id}-${direction}` }, beforeState.workingRevisionId, committed.revision.id);
  } else refreshGoalWithoutInsight(project);
  void recordStudyEvent(direction === "undo" ? "layout.undo" : "layout.redo", {
    transactionId: operationStep.transaction.id,
    status: "valid",
    placementIds: operationStep.transaction.operations.flatMap((operation) => operation.kind === "add" || operation.kind === "remove" ? [operation.placement.id] : [operation.after.id])
  }, committed.revision.id);
  recordStudyPostAiManualChange(`${operationStep.transaction.id}-${direction}`, operationStep.transaction.operations.flatMap((operation) => operation.kind === "add" || operation.kind === "remove" ? [operation.placement.id] : [operation.after.id]), committed.revision.id);
}

function persistWorkingRevisionAfterOperation(
  project: Project,
  placedUnits: PlacedSpaceUnit[],
  options: { candidate?: CandidateLayout | null; revisionId?: string; restoreVersionId?: string } = {}
): CoordinatedWorkingCommitResult {
  const state: StudioState = useStudioStore.getState();
  const repository = new LocalStorageDesignRepository();
  const design = state.activeLayoutId ? repository.getDesignRecord(state.activeLayoutId) : undefined;
  const revision = {
    id: options.revisionId ?? `revision-${project.id}-${state.activeLayoutId ?? "draft"}-${Date.now()}-${Math.round(Math.random() * 10000)}`,
    projectId: project.id,
    designId: state.activeLayoutId,
    baseVersionId: design?.currentVersionId,
    placedUnits,
    analysisState: {
      visibilityProbes: state.visibilityProbes,
      activeProbeId: state.activeProbeId,
      spatialAnalysisParameters: state.spatialAnalysisParameters
    },
    createdAt: new Date().toISOString()
  };
  const candidate = options.candidate === null ? undefined : options.candidate ?? state.candidate;
  return repository.commitWorkingLayout({
    projectId: project.id,
    designId: state.activeLayoutId,
    expectedRevisionId: state.workingRevisionId,
    restoreVersionId: options.restoreVersionId,
    revision,
    nextInstanceNumberBySpaceUnitId: state.nextInstanceNumberBySpaceUnitId,
    draftId: state.activeLayoutId ?? project.id,
    candidate,
    expectedCandidateUpdatedAt: candidate ? state.candidate?.updatedAt : undefined
  });
}

// Lock and viewpoint edits change the baseline but do not generate an impact message.
function refreshGoalWithoutInsight(project: Project) {
  const state = useStudioStore.getState();
  const revision = state.workingRevisionId;
  if (!revision || !getCurrentGoalSetVersion()) return;
  const current = () => useStudioStore.getState().workingRevisionId === revision && useStudioStore.getState().activeLayoutId === state.activeLayoutId;
  void buildDecisionContext({
    project, placedUnits: state.placedUnits, workingRevisionId: revision, designId: state.activeLayoutId,
    selectedPlacementId: state.selectedPlacedId, selectedSpaceUnitId: state.selectedSpaceUnitId,
    analysisState: { visibilityProbes: state.visibilityProbes, activeProbeId: state.activeProbeId, spatialAnalysisParameters: state.spatialAnalysisParameters }
  }).then(bundle => revalidateAgent(bundle, current)).catch(error => {
    if (current() && process.env.NODE_ENV !== "production") console.warn("[studio-goal] revalidation failed", error);
  });
}

function triggerDecisionInsight(project: Project, beforePlacedUnits: PlacedSpaceUnit[], afterPlacedUnits: PlacedSpaceUnit[], transaction: LayoutTransaction, beforeRevisionId?: string, sourceRevisionId?: string) {
  const state = useStudioStore.getState();
  const revisionId = sourceRevisionId ?? state.workingRevisionId ?? `working-${project.id}`;
  void useDecisionAssistantStore.getState().requestInsight(project, {
    beforePlacedUnits,
    afterPlacedUnits,
    transaction,
    designId: state.activeLayoutId,
    beforeRevisionId,
    sourceRevisionId: revisionId,
    triggerTransactionId: transaction.id,
    analysisState: {
      visibilityProbes: state.visibilityProbes,
      activeProbeId: state.activeProbeId,
      spatialAnalysisParameters: state.spatialAnalysisParameters
    },
    selectedPlacementId: state.selectedPlacedId,
    selectedSpaceUnitId: state.selectedSpaceUnitId,
    candidateReviewActive: state.candidatePreviewOpen,
    isCurrent: () => {
      const current = useStudioStore.getState();
      return current.activeLayoutId === state.activeLayoutId && (current.workingRevisionId ?? `working-${project.id}`) === revisionId && current.placedUnits === afterPlacedUnits;
    }
  });
}
function commitTransaction(
  project: Project,
  transaction: LayoutTransaction,
  options: {
    selectedPlacedId?: string;
    selectedSpaceUnitId?: string;
    candidateOverride?: CandidateLayout;
    revisionId?: string;
    restoreVersionId?: string;
  } = {}
): LayoutOperationStatus {
  const { selectedPlacedId, selectedSpaceUnitId, candidateOverride, revisionId, restoreVersionId } = options;
  const beforeState = useStudioStore.getState();
  const before = beforeState.placedUnits;
  if (useStudyStore.getState().transitioning) {
    void recordStudyEvent("layout.operation_rejected", {
      transactionId: transaction.id,
      label: transaction.label,
      source: transaction.source,
      operations: transaction.operations,
      reason: "study_transition_locked"
    }, beforeState.workingRevisionId);
    return "invalid_transaction";
  }
  void recordStudyEvent("layout.operation_attempted", {
    transactionId: transaction.id,
    label: transaction.label,
    source: transaction.source,
    operations: transaction.operations
  }, beforeState.workingRevisionId);
  const result = restoreVersionId && transaction.operations.length === 0
    ? { ok: true as const, placedUnits: before }
    : applyLayoutTransaction(project, before, transaction);
  if (!result.ok) {
    useStudioStore.setState({ lastOperationStatus: result.status });
    recordStudyLayoutTransaction(transaction, result.status, before, before, beforeState.workingRevisionId);
    return result.status;
  }
  const staleCandidate = candidateOverride ?? (transaction.source === "candidate"
    ? beforeState.candidate
    : candidateForIndependentLayoutChange(beforeState.candidate));
  if (staleCandidate?.status === "stale" && beforeState.candidate?.status !== "stale") {
    void recordStudyEvent("candidate.stale", {
      candidateId: staleCandidate.id,
      causedByTransactionId: transaction.id
    }, beforeState.workingRevisionId);
  }
  let committed: ReturnType<typeof persistWorkingRevisionAfterOperation>;
  try {
    committed = persistWorkingRevisionAfterOperation(project, result.placedUnits, { candidate: staleCandidate, revisionId, restoreVersionId });
  } catch {
    useStudioStore.setState({ lastOperationStatus: "invalid_transaction" });
    recordStudyLayoutTransaction(transaction, "invalid_transaction", before, before, beforeState.workingRevisionId);
    return "invalid_transaction";
  }
  const committedPlacedUnits = committed.revision.placedUnits;
  const committedCandidate = staleCandidate === null ? undefined : committed.candidate ?? staleCandidate;
  useDecisionAssistantStore.getState().invalidateForLayoutChange();
  if (transaction.operations.length) {
    operationHistory.record(before, committedPlacedUnits, transaction);
    legacySnapshotHistory.record(before, committedPlacedUnits, transaction);
  }
  useStudioStore.setState({
    ...(restoreVersionId && committed.revision.analysisState ? {
      ...hydrateAnalysisState(committed.revision.analysisState, beforeState.activeAnalysisLayer),
      environmentLayers: [],
      candidatePreviewOpen: false,
      candidatePlanningGate: undefined,
      candidateRefreshRequestId: undefined,
      candidateRefreshStatus: "idle" as const
    } : {}),
    placedUnits: committedPlacedUnits,
    candidate: committedCandidate,
    nextInstanceNumberBySpaceUnitId: committed.nextInstanceNumberBySpaceUnitId,
    workingRevisionId: committed.revision.id,
    selectedPlacedId,
    selectedSpaceUnitId,
    contextMenu: { visible: false },
    lastOperationStatus: "valid",
    ...historyState()
  });
  scheduleEvaluation(project, committedPlacedUnits);
  if (transaction.operations.some((operation) => operation.kind !== "set-locked")) {
    triggerDecisionInsight(project, before, committedPlacedUnits, transaction, beforeState.workingRevisionId, committed.revision.id);
  } else refreshGoalWithoutInsight(project);
  recordStudyLayoutTransaction(transaction, "valid", before, committedPlacedUnits, committed.revision.id);
  return "valid";
}
export const useStudioStore = create<StudioState>((set, get) => ({
  placedUnits: [],
  nextInstanceNumberBySpaceUnitId: {},
  canvasInteractionMode: "select",
  viewMode: "2d",
  rotationMode: false,
  viewportScale: 1,
  viewportResetToken: 0,
  activeAnalysisLayer: undefined,
  analysisOpacity: 0.55,
  analysisAuxiliary: { grid: true, unitOutlines: true, unitNames: true },
  visibilityProbeMode: "idle",
  spatialAnalysisParameters: defaultSpatialAnalysisParameters(),
  visibilityProbes: [],
  environmentLayers: [],
  evaluationStatus: "idle",
  evaluationRevision: 0,
  contextMenu: { visible: false },
  candidatePreviewOpen: false,
  candidateRefreshStatus: "idle",
  candidatePlanningGate: undefined,
  canUndo: false,
  canRedo: false,
  historyDepth: 0,
  lastOperationStatus: "valid",
  setInitialLayout: (project, initialPlacedUnits = [], activeLayoutId, workingRevisionId, candidate, initialCounter = {}, incomingAnalysisState) => {
    const preferences = new LocalStorageAnalysisRepository().load(project.id);
    const resolvedAnalysisState = incomingAnalysisState ?? { visibilityProbes: preferences.visibilityProbes, activeProbeId: preferences.activeProbeId, spatialAnalysisParameters: preferences.spatialAnalysisParameters };
    const validUnitIds = new Set(project.spaceUnits.map((unit) => unit.id));
    const hydrated = hydratePlacementInstanceNumbers(
      initialPlacedUnits.filter((placed) => validUnitIds.has(placed.spaceUnitId)),
      { nextBySpaceUnitId: initialCounter }
    );
    const placedUnits = hydrated.placedUnits;
    const hydratedCandidate = candidate
      ? candidate.baseRevisionId === workingRevisionId
        ? revalidateCandidate(project, placedUnits, candidate)
        : markCandidateStaleForExternalChange(candidate)
      : undefined;
    if (hydratedCandidate?.status === "stale" && candidate?.status !== "stale") {
      try {
        new LocalStorageDesignRepository().saveCandidate(hydratedCandidate);
      } catch (error) {
        if (process.env.NODE_ENV !== "production") console.warn("[studio-candidate] could not persist external stale marker", error);
      }
    }
    operationHistory.clear();
    legacySnapshotHistory.clear();
    useDecisionAssistantStore.getState().enterDesignScope(project.id, activeLayoutId);
    set({
      nextInstanceNumberBySpaceUnitId: hydrated.state.nextBySpaceUnitId,
      placedUnits,
      activeAnalysisLayer: preferences.activeLayer,
      analysisOpacity: preferences.opacity,
      analysisAuxiliary: preferences.auxiliary,
      ...hydrateAnalysisState(resolvedAnalysisState, preferences.activeLayer),
      selectedPlacedId: undefined,
      selectedSpaceUnitId: undefined,
      clipboardPlacedUnit: undefined,
      evaluationResult: undefined,
      environmentLayers: [],
      evaluationStatus: "idle",
      evaluationError: undefined,
      activeLayoutId,
      workingRevisionId,
      candidate: hydratedCandidate,
      candidatePreviewOpen: Boolean(hydratedCandidate),
      candidateRefreshStatus: "idle",
      candidateRefreshRequestId: undefined,
      candidatePlanningGate: undefined,
      lastOperationStatus: "valid",
      ...historyState()
    });
    scheduleEvaluation(project, placedUnits);
  },
  setVersionContext: (activeLayoutId, workingRevisionId, placedUnits, nextInstanceNumberBySpaceUnitId, savedCandidate) => {
    // A version save can keep the last comparison, never an in-flight request.
    // Changes to analysis settings already invalidate the source working revision.
    const current = get();
    const unchangedSave = current.activeLayoutId === activeLayoutId && current.workingRevisionId
      && placedUnits && placedUnits.length === current.placedUnits.length
      && placedUnits.every((unit, i) => placementEquals(unit, current.placedUnits[i])
        && unit.instanceNumber === current.placedUnits[i].instanceNumber)
      ? { previousRevisionId: current.workingRevisionId, savedRevisionId: workingRevisionId } : undefined;
    useDecisionAssistantStore.getState().enterDesignScope(undefined, activeLayoutId, unchangedSave);
    set({
      activeLayoutId, workingRevisionId, candidatePlanningGate: undefined,
      candidateRefreshRequestId: undefined, candidateRefreshStatus: "idle",
      ...(placedUnits ? { placedUnits } : {}),
      ...(nextInstanceNumberBySpaceUnitId ? { nextInstanceNumberBySpaceUnitId } : {}),
      ...(savedCandidate ? { candidate: savedCandidate, candidatePreviewOpen: isActiveCandidate(savedCandidate) } : {})
    });
  },
  ensureWorkingRevision: (project): string | undefined => {
    if (get().workingRevisionId) return get().workingRevisionId;
    try {
      const committed: CoordinatedWorkingCommitResult = persistWorkingRevisionAfterOperation(project, get().placedUnits);
      set({
        placedUnits: committed.revision.placedUnits,
        workingRevisionId: committed.revision.id,
        nextInstanceNumberBySpaceUnitId: committed.nextInstanceNumberBySpaceUnitId,
        candidate: committed.candidate ?? get().candidate,
        lastOperationStatus: "valid"
      });
      return committed.revision.id;
    } catch {
      set({ lastOperationStatus: "invalid_transaction" });
      return undefined;
    }
  },
  selectSpaceUnit: (spaceUnitId) => set({ selectedSpaceUnitId: spaceUnitId, selectedPlacedId: undefined, canvasInteractionMode: spaceUnitId ? "place_unit" : "select", visibilityProbeDraft: undefined, visibilityProbeMode: "idle", contextMenu: { visible: false } }),
  selectPlacedUnit: (placedId) => set({ selectedPlacedId: placedId, selectedSpaceUnitId: undefined, canvasInteractionMode: "select", visibilityProbeDraft: undefined, visibilityProbeMode: "idle", contextMenu: { visible: false } }),
  setCanvasInteractionMode: (mode) => set({ canvasInteractionMode: mode, selectedSpaceUnitId: mode === "place_unit" ? get().selectedSpaceUnitId : undefined, visibilityProbeDraft: mode === "visibility_probe_edit" ? get().visibilityProbeDraft : undefined, visibilityProbeMode: mode === "visibility_probe_create" ? "selecting" : mode === "visibility_probe_edit" ? "editing" : "idle", contextMenu: { visible: false } }),
  executeTransaction: (project, transaction, selectedPlacedId, candidate, revisionId) => commitTransaction(project, transaction, { selectedPlacedId, candidateOverride: candidate, revisionId }),
  placeSpaceUnit: (project, row, col) => {
    const selectedSpaceUnitId = get().selectedSpaceUnitId;
    const selectedUnit = project.spaceUnits.find((unit) => unit.id === selectedSpaceUnitId);
    if (!selectedUnit) return "invalid_by_rule";
    const reserved = reservePlacementInstanceNumber(get().nextInstanceNumberBySpaceUnitId, selectedUnit.id);
    const placement: PlacedSpaceUnit = {
      id: makePlacedId("placed", selectedUnit.id),
      spaceUnitId: selectedUnit.id,
      row,
      col,
      rotationDeg: 0,
      instanceNumber: reserved.instanceNumber
    };
    return commitTransaction(project, createLayoutTransaction("Add SpaceUnit", [{
      id: makeLayoutOperationId("add"),
      kind: "add",
      placement
    }]), { selectedPlacedId: placement.id, selectedSpaceUnitId });
  },
  movePlacedSpaceUnit: (project, placedId, row, col) => {
    const before = get().placedUnits.find((placed) => placed.id === placedId);
    if (!before) return "not_found";
    return commitTransaction(project, createLayoutTransaction("Move SpaceUnit", [{
      id: makeLayoutOperationId("move"),
      kind: "move",
      before,
      after: { ...before, row, col }
    }]), { selectedPlacedId: placedId });
  },
  rotateSelectedSpaceUnit: (project) => {
    const selectedPlacedId = get().selectedPlacedId;
    if (!selectedPlacedId) return "not_found";
    const before = get().placedUnits.find((placed) => placed.id === selectedPlacedId);
    const unit = findUnit(project, before);
    if (!before || !unit) return "not_found";
    if (!unit.rotatable) return "invalid_by_rule";
    const after = rotatePlacementAroundCenter(getRotatedFootprintCells(unit, 0), unit.footprint, before);
    return commitTransaction(project, createLayoutTransaction("Rotate SpaceUnit", [{
      id: makeLayoutOperationId("rotate"),
      kind: "rotate",
      before,
      after
    }]), { selectedPlacedId });
  },
  deleteSelectedSpaceUnit: (project) => {
    const selectedPlacedId = get().selectedPlacedId;
    if (!selectedPlacedId) return "not_found";
    const placement = get().placedUnits.find((placed) => placed.id === selectedPlacedId);
    if (!placement) return "not_found";
    return commitTransaction(project, createLayoutTransaction("Remove SpaceUnit", [{
      id: makeLayoutOperationId("remove"),
      kind: "remove",
      placement
    }]));
  },
  toggleSelectedLock: (project) => {
    const selectedPlacedId = get().selectedPlacedId;
    if (!selectedPlacedId) return "not_found";
    const before = get().placedUnits.find((placed) => placed.id === selectedPlacedId);
    if (!before) return "not_found";
    return commitTransaction(project, createLayoutTransaction(before.locked ? "Unlock SpaceUnit" : "Lock SpaceUnit", [{
      id: makeLayoutOperationId("set-locked"),
      kind: "set-locked",
      before,
      after: { ...before, locked: !before.locked }
    }]), { selectedPlacedId });
  },
  copySelectedSpaceUnit: () => {
    const selectedPlacedId = get().selectedPlacedId;
    const source = get().placedUnits.find((placed) => placed.id === selectedPlacedId);
    if (!source) return;
    set({ clipboardPlacedUnit: source, contextMenu: { visible: false } });
  },
  pasteCopiedSpaceUnit: (project, cell) => {
    const source = get().clipboardPlacedUnit;
    const unit = findUnit(project, source);
    if (!source || !unit) return "not_found";
    const reserved = reservePlacementInstanceNumber(get().nextInstanceNumberBySpaceUnitId, source.spaceUnitId);
    const id = makePlacedId("placed-copy", source.spaceUnitId);
    const unlockedSource = { ...source, locked: false };
    const candidates: PlacedSpaceUnit[] = cell
      ? [{ ...unlockedSource, id, row: cell.row, col: cell.col, instanceNumber: reserved.instanceNumber }]
      : Array.from({ length: 6 }, (_, index) => ({ ...offsetPlacement(unlockedSource, id, index + 1), instanceNumber: reserved.instanceNumber }));
    const draft = candidates.find((candidate) => {
      const transaction = createLayoutTransaction("Validate paste", [{
        id: makeLayoutOperationId("add"),
        kind: "add",
        placement: candidate
      }]);
      return applyLayoutTransaction(project, get().placedUnits, transaction).ok;
    });
    if (!draft) return "invalid_by_rule";
    return commitTransaction(project, createLayoutTransaction("Add copied SpaceUnit", [{
      id: makeLayoutOperationId("add"),
      kind: "add",
      placement: draft
    }]), { selectedPlacedId: draft.id });
  },
  duplicateSelectedSpaceUnit: (project) => {
    get().copySelectedSpaceUnit();
    return get().pasteCopiedSpaceUnit(project);
  },
  undo: (project) => applyHistoryStep("undo", project),
  redo: (project) => applyHistoryStep("redo", project),
  setViewMode: (viewMode) => {
    const previousViewMode = get().viewMode;
    set({ viewMode, rotationMode: viewMode === "2d" ? false : get().rotationMode, canvasInteractionMode: "select", selectedSpaceUnitId: undefined, visibilityProbeDraft: undefined, visibilityProbeMode: "idle" });
    if (previousViewMode !== viewMode) void recordStudyEvent("view.mode_changed", { from: previousViewMode, to: viewMode }, get().workingRevisionId);
  },
  toggleRotationMode: () => set({ rotationMode: get().viewMode === "2d" ? false : !get().rotationMode }),
  setViewportScale: (scale) => set({ viewportScale: clampScale(scale) }),
  resetViewportScale: () => set({ viewportScale: 1, viewportResetToken: get().viewportResetToken + 1 }),
  setActiveAnalysisLayer: (project, layerId) => {
    const state = get();
    if (layerId && layerId !== "visibility") {
      const result = state.environmentLayers.find((item) => item.layerId === layerId);
      if (state.evaluationStatus !== "calculating" && !isEvaluationLayerAvailable(result)) return;
    }
    set({
      activeAnalysisLayer: layerId,
      selectedSpaceUnitId: undefined,
      visibilityProbeMode: layerId === "visibility" && !state.visibilityProbe ? "selecting" : "idle",
      canvasInteractionMode: layerId === "visibility" && !state.visibilityProbe ? "visibility_probe_create" : "select",
      visibilityProbeDraft: layerId === "visibility" ? state.visibilityProbeDraft : undefined,
      probeError: undefined
    });
    persistAnalysisPreferences(project);
    if (state.activeAnalysisLayer !== layerId) {
      if (state.activeAnalysisLayer) void closeStudyEvidence(`analysis-layer:${state.activeAnalysisLayer}`, layerId ? "layer_switched" : "ui_closed");
      if (layerId) {
        const result = state.environmentLayers.find((item) => item.layerId === layerId);
        openStudyEvidence(`analysis-layer:${layerId}`, {
          evidenceKind: "analysis_layer",
          evidenceId: `analysis:${layerId}`,
          layerId,
          status: result?.status,
          displayedMin: result?.min,
          displayedMax: result?.max,
          displayedUnit: result?.unit
        }, state.workingRevisionId);
      }
      void recordStudyEvent("evidence.layer_changed", { from: state.activeAnalysisLayer, to: layerId }, state.workingRevisionId);
    }
  },
  setAnalysisOpacity: (project, opacity) => {
    set({ analysisOpacity: Math.max(0.1, Math.min(0.9, opacity)) });
    persistAnalysisPreferences(project);
  },
  toggleAnalysisAuxiliary: (project, key) => {
    set({ analysisAuxiliary: { ...get().analysisAuxiliary, [key]: !get().analysisAuxiliary[key] } });
    persistAnalysisPreferences(project);
  },
  selectVisibilityProbeCell: (project, row, col) => {
    const state = get();
    if (state.visibilityProbes.length >= 10 && !state.visibilityProbeDraft) { set({ probeError: "最多可保存 10 个视点。" }); return; }
    const draft = { ...createDefaultVisibilityProbe(project, { row, col }), id: `probe-${Date.now()}`, name: `视点${state.visibilityProbes.length + 1}` };
    const result = analyzeVisibilityProbe(project, state.placedUnits, draft);
    const draftState = resolveProbeDraftStatus(project, state.placedUnits, draft);
    if (result.status === "invalid") { set({ probeError: draftState.error ?? result.warnings[0] ?? "PROBE_CELL_INVALID", probeDraftValid: false, visibilityPreviewResult: result }); return; }
    set({ visibilityProbeDraft: draft, visibilityPreviewResult: result, probeDraftValid: true, visibilityProbeMode: "editing", canvasInteractionMode: "visibility_probe_edit", probeError: undefined });
  },
  updateVisibilityProbeDraft: (project, patch) => {
    const current = get().visibilityProbeDraft;
    if (!current) return;
    const next = { ...current, ...patch };
    const result = analyzeVisibilityProbe(project, get().placedUnits, next);
    const draftState = resolveProbeDraftStatus(project, get().placedUnits, next);
    set({ visibilityProbeDraft: next, visibilityPreviewResult: result, probeDraftValid: draftState.status === "valid", probeError: draftState.status === "valid" ? undefined : draftState.error ?? result.warnings[0] ?? "PROBE_INVALID" });
  },
  moveVisibilityProbeDraft: (project, row, col) => {
    const current = get().visibilityProbeDraft;
    if (current) get().updateVisibilityProbeDraft(project, { row, col });
  },
  confirmVisibilityProbe: (project) => {
    const draft = get().visibilityProbeDraft; if (!draft) return;
    const result = analyzeVisibilityProbe(project, get().placedUnits, draft);
    const draftState = resolveProbeDraftStatus(project, get().placedUnits, draft);
    if (result.status === "invalid" || draftState.status !== "valid") { set({ probeDraftValid: false, probeError: draftState.error ?? result.warnings[0] ?? "PROBE_INVALID", visibilityPreviewResult: result }); return; }
    const existing = get().visibilityProbes.some((probe) => probe.id === draft.id);
    const probes = existing ? get().visibilityProbes.map((probe) => probe.id === draft.id ? result.probe : probe) : [...get().visibilityProbes, result.probe];
    set({ visibilityProbe: result.probe, visibilityProbes: probes, activeProbeId: result.probe.id, visibilityProbeDraft: undefined, visibilityPreviewResult: undefined, probeDraftValid: undefined, visibilityProbeMode: "idle", canvasInteractionMode: "select", probeError: undefined, environmentLayers: replaceVisibilityResult(project, get().placedUnits, result.probe) });
    persistAnalysisPreferences(project);
    persistWorkingRevisionAnalysisState(project);
  },
  editVisibilityProbe: () => {
    const probe = get().visibilityProbe;
    if (!probe) return;
    set({ visibilityProbeDraft: { ...probe }, visibilityPreviewResult: undefined, probeDraftValid: true, visibilityProbeMode: "editing", canvasInteractionMode: "visibility_probe_edit", probeError: undefined });
  },
  createVisibilityProbe: () => set({ visibilityProbeDraft: undefined, visibilityPreviewResult: undefined, probeDraftValid: undefined, visibilityProbeMode: "selecting", canvasInteractionMode: "visibility_probe_create", probeError: undefined }),
  activateVisibilityProbe: (project, probeId) => {
    const probe = get().visibilityProbes.find((item) => item.id === probeId); if (!probe) return;
    const result = analyzeVisibilityProbe(project, get().placedUnits, probe);
    const draftState = resolveProbeDraftStatus(project, get().placedUnits, probe);
    if (result.status === "invalid" || draftState.status !== "valid") {
      const invalidProbe = { ...probe, status: draftState.status };
      set({ visibilityProbe: invalidProbe, activeProbeId: probeId, visibilityProbeDraft: { ...invalidProbe }, visibilityPreviewResult: result, probeDraftValid: false, probeError: draftState.error ?? "视点位置无效，请移动视点。", visibilityProbeMode: "editing", canvasInteractionMode: "visibility_probe_edit" });
      return;
    }
    set({ visibilityProbe: result.probe, activeProbeId: probeId, visibilityPreviewResult: undefined, probeDraftValid: undefined, environmentLayers: replaceVisibilityResult(project, get().placedUnits, result.probe), probeError: undefined });
    persistAnalysisPreferences(project);
    persistWorkingRevisionAnalysisState(project);
  },
  cancelVisibilityProbeEdit: () => set({ visibilityProbeDraft: undefined, visibilityPreviewResult: undefined, probeDraftValid: undefined, visibilityProbeMode: "idle", canvasInteractionMode: "select", probeError: undefined }),
  deleteVisibilityProbe: (project) => { const activeId = get().activeProbeId; const probes = get().visibilityProbes.filter((probe) => probe.id !== activeId); const next = probes[0]; set({ visibilityProbe: next, visibilityProbes: probes, activeProbeId: next?.id, visibilityProbeDraft: undefined, visibilityProbeMode: next ? "idle" : get().activeAnalysisLayer === "visibility" ? "selecting" : "idle", canvasInteractionMode: next ? "select" : get().activeAnalysisLayer === "visibility" ? "visibility_probe_create" : "select", probeError: undefined, visibilityPreviewResult: undefined, probeDraftValid: undefined, environmentLayers: next ? replaceVisibilityResult(project, get().placedUnits, next) : get().environmentLayers.filter((layer) => layer.layerId !== "visibility") }); persistAnalysisPreferences(project); persistWorkingRevisionAnalysisState(project); },  setContextMenu: (contextMenu) => set({ contextMenu }),
  setHoveredCandidateOperationId: (operationId) => set({ hoveredCandidateOperationId: operationId }),
  setFocusedCandidateOptionId: (optionId) => set({ focusedCandidateOptionId: optionId }),
  recompute: (project) => scheduleEvaluation(project, get().placedUnits),
  createDemoCandidate: (project) => { const status = createDemoCandidateAction(project, get, set); if (status === "valid") set({ canvasInteractionMode: "candidate_review", selectedSpaceUnitId: undefined, visibilityProbeDraft: undefined, visibilityProbeMode: "idle" }); return status; },
  createDecisionCandidate: (project, proposal) => { const status = createDecisionCandidateAction(project, proposal, get, set, resolveProposalProvenance(proposal.proposalId)); if (status === "valid") set({ canvasInteractionMode: "candidate_review", selectedSpaceUnitId: undefined, visibilityProbeDraft: undefined, visibilityProbeMode: "idle" }); return status; },
  createDecisionCandidateDetailed: (project, proposal) => { const result = createDecisionCandidateActionDetailed(project, proposal, get, set, resolveProposalProvenance(proposal.proposalId)); if (result.status === "valid") set({ canvasInteractionMode: "candidate_review", selectedSpaceUnitId: undefined, visibilityProbeDraft: undefined, visibilityProbeMode: "idle" }); return result; },
  replaceDecisionCandidate: (project, proposal) => replaceDecisionCandidateAction(project, proposal, get, set, resolveProposalProvenance(proposal.proposalId)),
  replaceDecisionCandidateDetailed: (project, proposal) => replaceDecisionCandidateActionDetailed(project, proposal, get, set, undefined, resolveProposalProvenance(proposal.proposalId)),
  acceptCandidateOperation: (project, operationId) => acceptCandidateOperationAction(project, operationId, get, set),
  acceptCandidateOperationAsync: (project, operationId) => acceptCandidateOperationActionAsync(project, operationId, get, set),
  acceptCandidateOptionAsync: (project, optionId) => acceptCandidateOptionActionAsync(project, optionId, get, set),
  refreshCandidateOptionsAsync: (project) => refreshRemainingCandidateOptionsActionAsync(project, get, set),
  acceptAllCandidateOperationsAsync: (project) => acceptAllCandidateOperationsActionAsync(project, get, set),
  acceptAllCandidateOperations: (project) => acceptAllCandidateOperationsAction(project, get, set),
  rejectCandidateOperation: (project, operationId) => rejectCandidateOperationAction(project, operationId, get, set),
  rejectCandidate: () => rejectCandidateAction(get, set),
  resumeCandidateReview: () => { if (isActiveCandidate(get().candidate)) set({ candidatePreviewOpen: true, canvasInteractionMode: "candidate_review", selectedSpaceUnitId: undefined, hoveredCandidateOperationId: undefined, focusedCandidateOptionId: undefined }); },
  exitCandidatePreview: () => set({ candidatePreviewOpen: false, canvasInteractionMode: "select", hoveredCandidateOperationId: undefined, focusedCandidateOptionId: undefined }),
  restoreDesignVersion: (project, version) => {
    const { activeLayoutId, placedUnits } = get();
    if (!activeLayoutId || version.designId !== activeLayoutId) return "not_found";
    return commitTransaction(project, createRestoreTransaction(placedUnits, version), { restoreVersionId: version.id });
  },
  beginCandidatePlanningGate: (assistantOperationId) => {
    const state = get();
    const candidate = state.candidate;
    const candidateContextFingerprint = candidate?.baseContextFingerprint ?? candidate?.decisionProposalSnapshot?.requestBaseline.contextFingerprint ?? "";
    if (!isActiveCandidate(candidate) || !state.workingRevisionId) return undefined;
    if (state.candidatePlanningGate?.candidateId === candidate.id) {
      set({
        candidatePlanningGate: {
          ...state.candidatePlanningGate,
          ...(state.candidatePlanningGate.phase === "pending_replacement" || state.candidatePlanningGate.phase === "replacement_stale" ? {} : { phase: "turn_pending" as const }),
          activeAssistantOperationId: assistantOperationId
        },
        candidateRefreshStatus: "idle",
        candidateRefreshRequestId: undefined
      });
      return { gateId: state.candidatePlanningGate.gateId, assistantOperationId };
    }
    const replacementGeneration = ++candidatePlanningGateSequence;
    const gateId = `candidate-planning-gate-${replacementGeneration}`;
    set({
      candidatePlanningGate: {
        phase: "turn_pending",
        gateId,
        replacementGeneration,
        candidateId: candidate.id,
        expectedCandidateUpdatedAt: candidate.updatedAt,
        expectedCandidateBaseRevisionId: candidate.baseRevisionId,
        expectedCandidateContextFingerprint: candidateContextFingerprint,
        workingRevisionId: state.workingRevisionId,
        contextFingerprint: candidateContextFingerprint,
        activeAssistantOperationId: assistantOperationId
      },
      candidateRefreshStatus: "idle",
      candidateRefreshRequestId: undefined
    });
    return { gateId, assistantOperationId };
  },
  resolveCandidatePlanningTurn: (lease, outcome) => {
    const gate = get().candidatePlanningGate;
    if (!gate || gate.gateId !== lease.gateId || gate.activeAssistantOperationId !== lease.assistantOperationId) return;
    if (gate.phase === "pending_replacement" || gate.phase === "replacement_stale") {
      set({ candidatePlanningGate: { ...gate, activeAssistantOperationId: undefined } });
      return;
    }
    if (outcome === "ordinary" || outcome === "cancelled") set({ candidatePlanningGate: undefined });
    else set({ candidatePlanningGate: { ...gate, phase: outcome, activeAssistantOperationId: undefined } });
  },
  stageCandidateReplacement: (lease, proposal) => {
    const state = get();
    const candidate = state.candidate;
    const gate = state.candidatePlanningGate;
    if (!gate
      || gate.gateId !== lease.gateId
      || gate.activeAssistantOperationId !== lease.assistantOperationId
      || !candidate
      || candidate.id !== gate.candidateId
      || candidate.updatedAt !== gate.expectedCandidateUpdatedAt
      || state.workingRevisionId !== proposal.baseRevisionId
      || proposal.requestBaseline.contextFingerprint !== proposal.baseContextFingerprint) return false;
    try {
      const replacementGeneration = ++candidatePlanningGateSequence;
      set({ candidatePlanningGate: {
        ...gate,
        phase: "pending_replacement",
        gateId: `candidate-planning-gate-${replacementGeneration}`,
        replacementGeneration,
        workingRevisionId: proposal.baseRevisionId,
        contextFingerprint: proposal.baseContextFingerprint,
        activeAssistantOperationId: undefined,
        proposalSnapshot: immutableProposalSnapshot(proposal)
      } });
      return true;
    } catch {
      set({ candidatePlanningGate: { ...gate, phase: "planning_blocked", activeAssistantOperationId: undefined } });
      return false;
    }
  },
  cancelPendingCandidateReplacement: (gateId) => {
    const gate = get().candidatePlanningGate;
    if (!gate || gate.gateId !== gateId || (gate.phase !== "pending_replacement" && gate.phase !== "replacement_stale")) return;
    set({ candidatePlanningGate: undefined });
  },
  clearCandidatePlanningGate: () => set({ candidatePlanningGate: undefined, candidateRefreshRequestId: undefined, candidateRefreshStatus: "idle" }),
  confirmCandidateReplacement: async (project, gateId) => {
    const gate = get().candidatePlanningGate;
    if (!gate || gate.gateId !== gateId || gate.phase !== "pending_replacement" || gate.activeAssistantOperationId) return undefined;
    const result = replaceDecisionCandidateActionDetailed(project, gate.proposalSnapshot, get, set, gate, resolveProposalProvenance(gate.proposalSnapshot.proposalId));
    if (result.status === "valid") {
      set({ candidatePlanningGate: undefined });
      return result;
    }
    if (result.status === "stale_operation") {
      const state = get();
      const repository = new LocalStorageDesignRepository();
      repository.invalidateCache();
      const revision = repository.getLatestWorkingRevision(project.id, state.activeLayoutId);
      const authoritativeCandidate = repository.getActiveCandidate(project.id, state.activeLayoutId);
      if (!revision || !authoritativeCandidate) {
        set({ candidate: authoritativeCandidate, candidatePreviewOpen: Boolean(authoritativeCandidate), candidatePlanningGate: undefined, candidateRefreshRequestId: undefined, candidateRefreshStatus: "idle" });
        return result;
      }
      let contextFingerprint = authoritativeCandidate.baseContextFingerprint ?? gate.contextFingerprint;
      try {
        const bundle = await buildDecisionContext({
          project,
          placedUnits: revision.placedUnits,
          workingRevisionId: revision.id,
          designId: state.activeLayoutId,
          analysisState: revision.analysisState ?? { visibilityProbes: state.visibilityProbes, activeProbeId: state.activeProbeId, spatialAnalysisParameters: state.spatialAnalysisParameters }
        });
        contextFingerprint = bundle.contextFingerprint;
      } catch (error) {
        if (process.env.NODE_ENV !== "production") {
          console.warn("[candidate-replacement] could not rebuild stale context", error instanceof Error ? error.name : "UnknownError");
        }
      }
      const currentGate = get().candidatePlanningGate;
      if (!currentGate || currentGate.gateId !== gateId || currentGate.phase !== "pending_replacement") return result;
      set({
        placedUnits: revision.placedUnits,
        workingRevisionId: revision.id,
        candidate: authoritativeCandidate,
        candidatePreviewOpen: true,
        candidateRefreshRequestId: undefined,
        candidateRefreshStatus: "idle",
        candidatePlanningGate: {
          ...currentGate,
          phase: "replacement_stale",
          expectedCandidateUpdatedAt: authoritativeCandidate.updatedAt,
          expectedCandidateBaseRevisionId: authoritativeCandidate.baseRevisionId,
          expectedCandidateContextFingerprint: authoritativeCandidate.baseContextFingerprint ?? contextFingerprint,
          workingRevisionId: revision.id,
          contextFingerprint,
          activeAssistantOperationId: undefined
        }
      });
    }
    return result;
  },
  isCandidateMutationBlocked: () => {
    const state = get();
    return Boolean(state.candidatePlanningGate && state.candidate?.id === state.candidatePlanningGate.candidateId);
  }
}));

useStudioStore.subscribe((state, previous) => {
  if (state.candidate !== previous.candidate) observeStudioCandidate(state.candidate);
});

registerCandidatePlanningGateClearer(() => useStudioStore.setState({
  candidatePlanningGate: undefined,
  candidateRefreshRequestId: undefined,
  candidateRefreshStatus: "idle"
}));

export function getUnitByPlacement(project: Project, placed: PlacedSpaceUnit): SpaceUnit | undefined {
  return project.spaceUnits.find((unit) => unit.id === placed.spaceUnitId);
}
