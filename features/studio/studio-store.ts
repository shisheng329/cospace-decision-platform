"use client";

import { create } from "zustand";
import type {
  EvaluationLayerResult,
  EvaluationResult,
  PlacedSpaceUnit,
  Project,
  SimulationLayerType,
  SpaceUnit,
  ViewMode
} from "@/domain/types";
import { buildEvaluationContext } from "@/engines/evaluation-context";
import { getRotatedFootprintCells, validatePlacement } from "@/engines/geometry-engine";
import { offsetPlacement, rotatePlacementAroundCenter } from "@/engines/grid-edit-engine";
import { isEvaluationLayerAvailable } from "./Layers/layer-availability";
import { evaluateLayoutBundle } from "@/engines/scoring-engine/platform-v2";

type ContextMenuState =
  | { visible: false }
  | { visible: true; x: number; y: number; placedId?: string; cell?: { row: number; col: number } };

export type EvaluationStatus = "idle" | "calculating" | "partial" | "complete" | "failed";

type StudioState = {
  selectedSpaceUnitId?: string;
  selectedPlacedId?: string;
  placedUnits: PlacedSpaceUnit[];
  viewMode: ViewMode;
  rotationMode: boolean;
  viewportScale: number;
  viewportResetToken: number;
  activeLayers: Record<string, boolean>;
  evaluationResult?: EvaluationResult;
  environmentLayers: EvaluationLayerResult[];
  evaluationStatus: EvaluationStatus;
  evaluationRevision: number;
  evaluationError?: string;
  activeLayoutId?: string;
  contextMenu: ContextMenuState;
  clipboardPlacedUnit?: PlacedSpaceUnit;
  historyPast: PlacedSpaceUnit[][];
  historyFuture: PlacedSpaceUnit[][];
  setInitialLayout: (project: Project, initialPlacedUnits?: PlacedSpaceUnit[], activeLayoutId?: string) => void;
  selectSpaceUnit: (spaceUnitId?: string) => void;
  selectPlacedUnit: (placedId?: string) => void;
  placeSpaceUnit: (project: Project, row: number, col: number) => string;
  movePlacedSpaceUnit: (project: Project, placedId: string, row: number, col: number) => string;
  rotateSelectedSpaceUnit: (project: Project) => void;
  deleteSelectedSpaceUnit: (project: Project) => void;
  copySelectedSpaceUnit: () => void;
  pasteCopiedSpaceUnit: (project: Project, cell?: { row: number; col: number }) => void;
  duplicateSelectedSpaceUnit: (project: Project) => void;
  undo: (project: Project) => void;
  redo: (project: Project) => void;
  setViewMode: (viewMode: ViewMode) => void;
  toggleRotationMode: () => void;
  setViewportScale: (scale: number) => void;
  resetViewportScale: () => void;
  toggleLayer: (layerId: SimulationLayerType) => void;
  setContextMenu: (contextMenu: ContextMenuState) => void;
  recompute: (project: Project) => void;
};

const maxHistory = 50;
const evaluationDebounceMs = 150;
let evaluationTimer: ReturnType<typeof setTimeout> | undefined;
let latestEvaluationRunId = 0;
function cancelEvaluationForEmptyLayout() {
  latestEvaluationRunId += 1;
  if (evaluationTimer) {
    clearTimeout(evaluationTimer);
    evaluationTimer = undefined;
  }
  useStudioStore.setState({
    evaluationResult: undefined,
    environmentLayers: [],
    activeLayers: {},
    evaluationStatus: "idle",
    evaluationRevision: latestEvaluationRunId,
    evaluationError: undefined
  });
}


function scheduleEvaluation(project: Project, placedUnits: PlacedSpaceUnit[]) {
  if (placedUnits.length === 0) {
    cancelEvaluationForEmptyLayout();
    return;
  }
  const runId = ++latestEvaluationRunId;
  if (evaluationTimer) clearTimeout(evaluationTimer);
  useStudioStore.setState({
    evaluationResult: undefined,
    environmentLayers: [],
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
      useStudioStore.setState({
        evaluationResult: bundle.evaluationResult,
        environmentLayers: bundle.environmentLayers,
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

function clampScale(scale: number) {
  return Math.max(0.6, Math.min(1.8, scale));
}

function withHistory(historyPast: PlacedSpaceUnit[][], placedUnits: PlacedSpaceUnit[]) {
  return [...historyPast, placedUnits].slice(-maxHistory);
}

function commitPlacedUnits(project: Project, placedUnits: PlacedSpaceUnit[], selectedPlacedId?: string) {
  const current = useStudioStore.getState();
  useStudioStore.setState({
    placedUnits,
    selectedPlacedId,
    selectedSpaceUnitId: undefined,
    historyPast: withHistory(current.historyPast, current.placedUnits),
    historyFuture: []
  });
  scheduleEvaluation(project, placedUnits);
}

function findUnit(project: Project, placed: PlacedSpaceUnit | undefined) {
  return project.spaceUnits.find((unit) => unit.id === placed?.spaceUnitId);
}

function makePlacedId(prefix: string, unitId: string) {
  return `${prefix}-${unitId}-${Date.now()}-${Math.round(Math.random() * 10000)}`;
}

export const useStudioStore = create<StudioState>((set, get) => ({
  placedUnits: [],
  viewMode: "2d",
  rotationMode: false,
  viewportScale: 1,
  viewportResetToken: 0,
  activeLayers: {},
  environmentLayers: [],
  evaluationStatus: "idle",
  evaluationRevision: 0,
  contextMenu: { visible: false },
  historyPast: [],
  historyFuture: [],
  setInitialLayout: (project, initialPlacedUnits = [], activeLayoutId) => {
    const validUnitIds = new Set(project.spaceUnits.map((unit) => unit.id));
    const placedUnits = initialPlacedUnits.filter((placed) => validUnitIds.has(placed.spaceUnitId));
    const activeLayers: Record<string, boolean> = {};
    set({
      placedUnits,
      activeLayers,
      selectedPlacedId: undefined,
      selectedSpaceUnitId: undefined,
      historyPast: [],
      historyFuture: [],
      clipboardPlacedUnit: undefined,
      evaluationResult: undefined,
      environmentLayers: [],
      evaluationStatus: "idle",
      evaluationError: undefined,
      activeLayoutId
    });
    scheduleEvaluation(project, placedUnits);
  },
  selectSpaceUnit: (spaceUnitId) => set({ selectedSpaceUnitId: spaceUnitId, selectedPlacedId: undefined, contextMenu: { visible: false } }),
  selectPlacedUnit: (placedId) => set({ selectedPlacedId: placedId, selectedSpaceUnitId: undefined, contextMenu: { visible: false } }),
  placeSpaceUnit: (project, row, col) => {
    const selectedSpaceUnitId = get().selectedSpaceUnitId;
    const selectedUnit = project.spaceUnits.find((unit) => unit.id === selectedSpaceUnitId);
    if (!selectedUnit) return "invalid_by_rule";
    const draft: PlacedSpaceUnit = {
      id: makePlacedId("placed", selectedUnit.id),
      spaceUnitId: selectedUnit.id,
      row,
      col,
      rotationDeg: 0
    };
    const status = validatePlacement(project, get().placedUnits, selectedUnit, draft);
    if (status !== "valid") return status;
    const placedUnits = [...get().placedUnits, draft];
    const current = get();
    set({
      placedUnits,
      selectedPlacedId: draft.id,
      selectedSpaceUnitId,
      historyPast: withHistory(current.historyPast, current.placedUnits),
      historyFuture: []
    });
    scheduleEvaluation(project, placedUnits);
    return status;
  },
  movePlacedSpaceUnit: (project, placedId, row, col) => {
    const current = get().placedUnits.find((placed) => placed.id === placedId);
    const unit = findUnit(project, current);
    if (!current || !unit) return "invalid_by_rule";
    const draft = { ...current, row, col };
    const status = validatePlacement(project, get().placedUnits, unit, draft);
    if (status !== "valid") return status;
    const placedUnits = get().placedUnits.map((placed) => (placed.id === placedId ? draft : placed));
    commitPlacedUnits(project, placedUnits, placedId);
    return status;
  },
  rotateSelectedSpaceUnit: (project) => {
    const selectedPlacedId = get().selectedPlacedId;
    if (!selectedPlacedId) return;
    const current = get().placedUnits.find((placed) => placed.id === selectedPlacedId);
    const unit = findUnit(project, current);
    if (!current || !unit || !unit.rotatable) return;
    const rotated = rotatePlacementAroundCenter(getRotatedFootprintCells(unit, 0), unit.footprint, current);
    const status = validatePlacement(project, get().placedUnits, unit, rotated);
    if (status !== "valid") return;
    const placedUnits = get().placedUnits.map((placed) => (placed.id === selectedPlacedId ? rotated : placed));
    commitPlacedUnits(project, placedUnits, selectedPlacedId);
    set({ contextMenu: { visible: false } });
  },
  deleteSelectedSpaceUnit: (project) => {
    const selectedPlacedId = get().selectedPlacedId;
    if (!selectedPlacedId) return;
    const placedUnits = get().placedUnits.filter((placed) => placed.id !== selectedPlacedId);
    commitPlacedUnits(project, placedUnits, undefined);
    set({ contextMenu: { visible: false } });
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
    if (!source || !unit) return;
    const id = makePlacedId("placed-copy", source.spaceUnitId);
    const candidates: PlacedSpaceUnit[] = cell
      ? [{ ...source, id, row: cell.row, col: cell.col }]
      : Array.from({ length: 6 }, (_, index) => offsetPlacement(source, id, index + 1));
    const draft = candidates.find((candidate) => validatePlacement(project, get().placedUnits, unit, candidate) === "valid");
    if (!draft) return;
    const placedUnits = [...get().placedUnits, draft];
    commitPlacedUnits(project, placedUnits, draft.id);
    set({ contextMenu: { visible: false } });
  },
  duplicateSelectedSpaceUnit: (project) => {
    get().copySelectedSpaceUnit();
    get().pasteCopiedSpaceUnit(project);
  },
  undo: (project) => {
    const historyPast = get().historyPast;
    const previous = historyPast[historyPast.length - 1];
    if (!previous) return;
    const placedUnits = previous;
    set({
      placedUnits,
      selectedPlacedId: undefined,
      selectedSpaceUnitId: undefined,
      historyPast: historyPast.slice(0, -1),
      historyFuture: [get().placedUnits, ...get().historyFuture].slice(0, maxHistory),
      contextMenu: { visible: false }
    });
    scheduleEvaluation(project, placedUnits);
  },
  redo: (project) => {
    const historyFuture = get().historyFuture;
    const next = historyFuture[0];
    if (!next) return;
    const placedUnits = next;
    set({
      placedUnits,
      selectedPlacedId: undefined,
      selectedSpaceUnitId: undefined,
      historyPast: withHistory(get().historyPast, get().placedUnits),
      historyFuture: historyFuture.slice(1),
      contextMenu: { visible: false }
    });
    scheduleEvaluation(project, placedUnits);
  },
  setViewMode: (viewMode) => set({ viewMode, rotationMode: viewMode === "2d" ? false : get().rotationMode }),
  toggleRotationMode: () => set({ rotationMode: get().viewMode === "2d" ? false : !get().rotationMode }),
  setViewportScale: (scale) => set({ viewportScale: clampScale(scale) }),
  resetViewportScale: () => set({ viewportScale: 1, viewportResetToken: get().viewportResetToken + 1 }),
  toggleLayer: (layerId) => {
    const state = get();
    const result = state.environmentLayers.find((layer) => layer.layerId === layerId);
    if (!isEvaluationLayerAvailable(result)) return;
    set({ activeLayers: { ...state.activeLayers, [layerId]: !state.activeLayers[layerId] } });
  },
  setContextMenu: (contextMenu) => set({ contextMenu }),
  recompute: (project) => scheduleEvaluation(project, get().placedUnits)
}));

export function getUnitByPlacement(project: Project, placed: PlacedSpaceUnit): SpaceUnit | undefined {
  return project.spaceUnits.find((unit) => unit.id === placed.spaceUnitId);
}