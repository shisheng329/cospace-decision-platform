"use client";

import { create } from "zustand";
import type { PlacedSpaceUnit, Project, ScoreResult, SimulationLayerType, SimulationResult, SpaceUnit, ViewMode } from "@/domain/types";
import { validatePlacement } from "@/engines/geometry-engine";
import { ScoringEngine } from "@/engines/scoring-engine";
import { SimulationEngine } from "@/engines/simulation-engine";

type ContextMenuState =
  | { visible: false }
  | { visible: true; x: number; y: number; placedId?: string; cell?: { row: number; col: number } };

type StudioState = {
  selectedSpaceUnitId?: string;
  selectedPlacedId?: string;
  placedUnits: PlacedSpaceUnit[];
  viewMode: ViewMode;
  rotationMode: boolean;
  viewportScale: number;
  activeLayers: Record<string, boolean>;
  scoreResult?: ScoreResult;
  simulationResult?: SimulationResult;
  contextMenu: ContextMenuState;
  setInitialLayout: (project: Project, initialPlacedUnits?: PlacedSpaceUnit[]) => void;
  selectSpaceUnit: (spaceUnitId?: string) => void;
  selectPlacedUnit: (placedId?: string) => void;
  placeSpaceUnit: (project: Project, row: number, col: number) => string;
  rotateSelectedSpaceUnit: (project: Project) => void;
  deleteSelectedSpaceUnit: (project: Project) => void;
  duplicateSelectedSpaceUnit: (project: Project) => void;
  setViewMode: (viewMode: ViewMode) => void;
  toggleRotationMode: () => void;
  setViewportScale: (scale: number) => void;
  resetViewportScale: () => void;
  toggleLayer: (layerId: SimulationLayerType) => void;
  setContextMenu: (contextMenu: ContextMenuState) => void;
  recompute: (project: Project) => void;
};

const simulationEngine = new SimulationEngine();
const scoringEngine = new ScoringEngine();

function compute(project: Project, placedUnits: PlacedSpaceUnit[]) {
  const simulationResult = simulationEngine.run(project, { placedUnits }, project.simulationRuleSet);
  const scoreResult = scoringEngine.calculate(project, { placedUnits }, project.scoringRuleSet, simulationResult);
  return { simulationResult, scoreResult };
}

function clampScale(scale: number) {
  return Math.max(0.6, Math.min(1.8, scale));
}

export const useStudioStore = create<StudioState>((set, get) => ({
  placedUnits: [],
  viewMode: "2d",
  rotationMode: false,
  viewportScale: 1,
  activeLayers: {},
  contextMenu: { visible: false },
  setInitialLayout: (project, initialPlacedUnits = []) => {
    const validUnitIds = new Set(project.spaceUnits.map((unit) => unit.id));
    const placedUnits = initialPlacedUnits.filter((placed) => validUnitIds.has(placed.spaceUnitId));
    const activeLayers = Object.fromEntries(project.simulationRuleSet.layers.map((layer) => [layer.id, layer.defaultVisible]));
    set({ placedUnits, activeLayers, ...compute(project, placedUnits) });
  },
  selectSpaceUnit: (spaceUnitId) => set({ selectedSpaceUnitId: spaceUnitId, selectedPlacedId: undefined, contextMenu: { visible: false } }),
  selectPlacedUnit: (placedId) => set({ selectedPlacedId: placedId, selectedSpaceUnitId: undefined, contextMenu: { visible: false } }),
  placeSpaceUnit: (project, row, col) => {
    const selectedSpaceUnitId = get().selectedSpaceUnitId;
    const selectedUnit = project.spaceUnits.find((unit) => unit.id === selectedSpaceUnitId);
    if (!selectedUnit) {
      return "invalid_by_rule";
    }
    const draft: PlacedSpaceUnit = {
      id: `placed-${selectedUnit.id}-${Date.now()}`,
      spaceUnitId: selectedUnit.id,
      row,
      col,
      rotationDeg: 0
    };
    const status = validatePlacement(project, get().placedUnits, selectedUnit, draft);
    if (status !== "valid") {
      return status;
    }
    const placedUnits = [...get().placedUnits, draft];
    set({ placedUnits, selectedPlacedId: draft.id, selectedSpaceUnitId, ...compute(project, placedUnits) });
    return status;
  },
  rotateSelectedSpaceUnit: (project) => {
    const selectedPlacedId = get().selectedPlacedId;
    if (!selectedPlacedId) return;
    const current = get().placedUnits.find((placed) => placed.id === selectedPlacedId);
    const unit = project.spaceUnits.find((candidate) => candidate.id === current?.spaceUnitId);
    if (!current || !unit || !unit.rotatable) return;
    const rotated = { ...current, rotationDeg: (current.rotationDeg + 90) % 360 };
    const status = validatePlacement(project, get().placedUnits, unit, rotated);
    if (status !== "valid") return;
    const placedUnits = get().placedUnits.map((placed) => (placed.id === selectedPlacedId ? rotated : placed));
    set({ placedUnits, ...compute(project, placedUnits), contextMenu: { visible: false } });
  },
  deleteSelectedSpaceUnit: (project) => {
    const selectedPlacedId = get().selectedPlacedId;
    if (!selectedPlacedId) return;
    const placedUnits = get().placedUnits.filter((placed) => placed.id !== selectedPlacedId);
    set({ placedUnits, selectedPlacedId: undefined, ...compute(project, placedUnits), contextMenu: { visible: false } });
  },
  duplicateSelectedSpaceUnit: (project) => {
    const selectedPlacedId = get().selectedPlacedId;
    const source = get().placedUnits.find((placed) => placed.id === selectedPlacedId);
    const unit = project.spaceUnits.find((candidate) => candidate.id === source?.spaceUnitId);
    if (!source || !unit) return;
    const draft = { ...source, id: `placed-copy-${Date.now()}`, row: source.row + 1, col: source.col + 1 };
    if (validatePlacement(project, get().placedUnits, unit, draft) !== "valid") return;
    const placedUnits = [...get().placedUnits, draft];
    set({ placedUnits, selectedPlacedId: draft.id, ...compute(project, placedUnits), contextMenu: { visible: false } });
  },
  setViewMode: (viewMode) => set({ viewMode, rotationMode: viewMode === "2d" ? false : get().rotationMode }),
  toggleRotationMode: () => set({ rotationMode: get().viewMode === "2d" ? false : !get().rotationMode }),
  setViewportScale: (scale) => set({ viewportScale: clampScale(scale) }),
  resetViewportScale: () => set({ viewportScale: 1 }),
  toggleLayer: (layerId) => set({ activeLayers: { ...get().activeLayers, [layerId]: !get().activeLayers[layerId] } }),
  setContextMenu: (contextMenu) => set({ contextMenu }),
  recompute: (project) => set(compute(project, get().placedUnits))
}));

export function getUnitByPlacement(project: Project, placed: PlacedSpaceUnit): SpaceUnit | undefined {
  return project.spaceUnits.find((unit) => unit.id === placed.spaceUnitId);
}
