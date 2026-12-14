import type { DecisionContext, DecisionContextBundle } from "@/domain/decision";
import type { SpatialAnalysisState } from "@/domain/design";
import type { PlacedSpaceUnit, Project } from "@/domain/types";
import { buildEvaluationContext } from "@/engines/evaluation-context";
import { getPlacedCells } from "@/engines/geometry-engine";
import { getPlacementDisplayCode } from "@/engines/placement-code-engine";
import { evaluateLayoutBundle } from "@/engines/scoring-engine/platform-v2";
import { resolveGridSurface } from "@/engines/grid-surface-engine";
import { defaultSpatialAnalysisParameters } from "@/domain/spatial-analysis";
import { fingerprintDecisionContext, sha256Fingerprint } from "./fingerprint";
import { parseDecisionContext } from "./schema";
import { buildDecisionMetricCatalog } from "./metric-catalog";

export type DecisionContextBuildInput = {
  project: Project;
  placedUnits: PlacedSpaceUnit[];
  workingRevisionId: string;
  designId?: string;
  selectedPlacementId?: string;
  selectedSpaceUnitId?: string;
  analysisState?: SpatialAnalysisState;
  signal?: AbortSignal;
};

export class DecisionContextDataError extends Error {
  constructor(readonly code: "non_finite_numeric" | "placement_reference", message: string) {
    super(message);
    this.name = "DecisionContextDataError";
  }
}

function assertFinitePlacementValues(placements: PlacedSpaceUnit[]) {
  for (const placement of placements) {
    for (const [field, value] of [["row", placement.row], ["col", placement.col], ["rotationDeg", placement.rotationDeg]] as const) {
      if (!Number.isFinite(value)) throw new DecisionContextDataError("non_finite_numeric", `Placement ${placement.id} has invalid ${field}.`);
    }
  }
}

function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) throw new DOMException("Decision context build cancelled", "AbortError");
}

function heightForUnit(project: Project, unitId: string) {
  const unit = project.spaceUnits.find((candidate) => candidate.id === unitId);
  if (!unit) return 0;
  const compositionHeight = unit.composition.reduce((max, item) => {
    const base = project.baseUnits.find((candidate) => candidate.id === item.baseUnitId);
    return Math.max(max, (item.z ?? 0) + (base?.heightM ?? 0));
  }, 0);
  return Math.max(unit.heightM ?? 0, compositionHeight);
}

function numericLayerValues(layer: { cells: Array<{ value?: number; magnitude?: number }> }) {
  return layer.cells.flatMap((cell) => {
    const value = typeof cell.value === "number" ? cell.value : cell.magnitude;
    return typeof value === "number" && Number.isFinite(value) ? [value] : [];
  });
}

function layerAggregate(layer: { unit: string; cells: Array<{ value?: number; magnitude?: number }> }) {
  const values = numericLayerValues(layer);
  return { value: values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null, unit: layer.unit, cellCount: values.length };
}

export async function buildDecisionContext(input: DecisionContextBuildInput): Promise<DecisionContextBundle> {
  throwIfAborted(input.signal);
  assertFinitePlacementValues(input.placedUnits);
  const unitIds = new Set(input.project.spaceUnits.map((unit) => unit.id));
  const orphan = input.placedUnits.find((placement) => !unitIds.has(placement.spaceUnitId));
  if (orphan) throw new DecisionContextDataError("placement_reference", `Placement ${orphan.id} references an unavailable SpaceUnit.`);
  const surfaces = resolveGridSurface(input.project);
  const parameters = input.analysisState?.spatialAnalysisParameters ?? defaultSpatialAnalysisParameters();
  const surfaceRevision = await sha256Fingerprint({
    gridId: input.project.grid.id,
    allowedCells: input.project.grid.allowedCells,
    blockedCells: input.project.grid.blockedCells,
    surfaceCells: surfaces
  });
  throwIfAborted(input.signal);

  const evaluationContext = buildEvaluationContext(input.project, { placedUnits: input.placedUnits });
  const bundle = evaluateLayoutBundle(
    evaluationContext,
    input.project.scoringRuleSet,
    input.project.scoringTargets,
    input.workingRevisionId
  );
  throwIfAborted(input.signal);

  const placements = input.placedUnits.map((placement) => {
    const unit = input.project.spaceUnits.find((candidate) => candidate.id === placement.spaceUnitId);
    return {
      id: placement.id,
      spaceUnitId: placement.spaceUnitId,
      row: placement.row,
      col: placement.col,
      rotationDeg: placement.rotationDeg,
      locked: placement.locked === true,
      displayCode: getPlacementDisplayCode(input.project, placement),
      instanceNumber: placement.instanceNumber,
      footprint: unit ? getPlacedCells(unit, placement) : []
    };
  }).sort((a, b) => a.id.localeCompare(b.id));

  const availableSpaceUnits = input.project.spaceUnits.map((unit) => ({
    id: unit.id,
    displayCode: input.project.spaceUnitCodeRegistry.codeBySpaceUnitId[unit.id],
    name: unit.name,
    category: unit.category,
    footprint: unit.footprint,
    heightM: heightForUnit(input.project, unit.id),
    rotatable: unit.rotatable,
    metrics: { ...unit.metrics },
    supportedSimulationLayers: [...unit.supportedSimulationLayers]
  })).sort((a, b) => a.id.localeCompare(b.id));

  const activeProbe = input.analysisState?.activeProbeId
    ? input.analysisState.visibilityProbes.find((probe) => probe.id === input.analysisState?.activeProbeId)
    : input.analysisState?.visibilityProbes[0];

  const analysisResults = await Promise.all(bundle.environmentLayers.map(async (layer) => ({
    layerId: layer.layerId,
    analysisId: "analysisId" in layer && typeof layer.analysisId === "string" ? layer.analysisId : undefined,
    status: layer.status,
    formulaVersion: layer.formulaVersion,
    inputFingerprint: await sha256Fingerprint({
      layerId: layer.layerId,
      analysisId: "analysisId" in layer && typeof layer.analysisId === "string" ? layer.analysisId : undefined,
      placements,
      parameters,
      ...(layer.layerId === "sunlight" ? { calculationRevision: bundle.evaluationResult.calculationRevision } : {}),
      surfaceRevision
    }),
    summary: {
      min: layer.min,
      max: layer.max,
      unit: layer.unit,
      cellCount: layer.cells.length,
      overallScore: bundle.evaluationResult.overallScore
    },
    aggregate: layerAggregate(layer),
    cells: layer.cells.flatMap((cell) => {
      const value = "value" in cell ? cell.value : "magnitude" in cell ? cell.magnitude : undefined;
      return typeof value === "number" && Number.isFinite(value) ? [{ row: cell.row, col: cell.col, value }] : [];
    })
  })));

  const evaluation = {
    overallScore: bundle.evaluationResult.overallScore,
    dimensions: bundle.evaluationResult.dimensions.map((dimension) => ({
      dimensionId: dimension.dimensionId,
      score: dimension.score,
      indicators: dimension.indicators.map((indicator) => ({
        indicatorId: indicator.indicatorId,
        score: indicator.score,
        rawValue: indicator.rawValue,
        rawUnit: indicator.rawUnit,
        status: indicator.status
      }))
    }))
  };
  const metricCatalog = buildDecisionMetricCatalog({ project: input.project, evaluation, analysisResults });
  const metricCatalogRevision = await sha256Fingerprint({
    scoringRuleVersion: input.project.scoringRuleSet.version,
    simulationRuleVersion: input.project.simulationRuleSet.version,
    scoringTargets: input.project.scoringTargets,
    metricCatalog
  });

  const context: DecisionContext = {
    projectId: input.project.id,
    designId: input.designId,
    workingRevisionId: input.workingRevisionId,
    projectVersion: input.project.projectVersion,
    placements,
    availableSpaceUnits,
    selectedPlacementId: input.selectedPlacementId,
    selectedSpaceUnitId: input.selectedSpaceUnitId,
    grid: {
      rows: input.project.grid.rows,
      cols: input.project.grid.cols,
      cellSizeM: input.project.grid.cellSizeM,
      northAngleDeg: input.project.site.northAngleDeg,
      surfaceRevision,
      surfaces: surfaces.map((cell) => ({
        row: cell.row,
        col: cell.col,
        surface: cell.surface,
        analysisEnabled: cell.analysisEnabled,
        probeAllowed: cell.probeAllowed,
        visibilityTraversable: cell.visibilityTraversable
      }))
    },
    targetRegions: input.project.site.analysisRegions?.map((region) => ({
      id: region.id,
      name: { ...region.name },
      aliases: [...(region.aliases ?? [])],
      source: region.source,
      cells: region.cells.map((cell) => ({ row: cell.row, col: cell.col }))
    })),
    spatialAnalysisParameters: parameters,
    activeVisibilityProbe: activeProbe ? { ...activeProbe } : undefined,
    allowedOperations: ["add", "move", "rotate", "remove"],
    constraints: {
      maxPlacedUnits: input.project.projectLimits.maxPlacedUnits,
      allowedCellCount: input.project.grid.allowedCells.length,
      lockedPlacementIds: placements.filter((placement) => placement.locked).map((placement) => placement.id)
    },
    scoringRuleVersion: input.project.scoringRuleSet.version,
    simulationRuleVersion: input.project.simulationRuleSet.version,
    metricCatalogRevision,
    metricCatalog,
    evaluation,
    analysisResults: analysisResults.sort((a, b) => a.layerId.localeCompare(b.layerId))
  };

  const validatedContext = parseDecisionContext(context);
  return { context: validatedContext, contextFingerprint: await fingerprintDecisionContext(validatedContext) };
}
