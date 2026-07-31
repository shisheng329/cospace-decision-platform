import type {
  GridCellRef,
  PlacedSpaceUnit,
  Project,
  VisibilityAnalysisResult,
  VisibilityCoverageCell,
  VisibilityProbe,
  VisibilityRayClassification,
  VisibilityRayResult
} from "@/domain/types";
import { buildEvaluationContext } from "@/engines/evaluation-context";
import { gridCellCenterToWorld } from "@/engines/grid-coordinate-engine";

const key = (cell: GridCellRef) => `${cell.row}:${cell.col}`;
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export function resolveVisibilityAllowedCells(project: Project): GridCellRef[] {
  if (project.grid.allowedCells.length > 0) return project.grid.allowedCells.map((cell) => ({ ...cell }));
  const blocked = new Set(project.grid.blockedCells.map(key));
  return Array.from({ length: project.grid.rows * project.grid.cols }, (_, index) => ({
    row: Math.floor(index / project.grid.cols),
    col: index % project.grid.cols
  })).filter((cell) => !blocked.has(key(cell)));
}

export const VISIBILITY_HEADING_CONVENTION = "clockwise_from_north" as const;
export const GRID_WORLD_COORDINATE_CONVENTION = "x_east_y_up_z_south_cell_center" as const;

export function normalizeHeadingDeg(value: number): number {
  return ((value % 360) + 360) % 360;
}

export function headingToWorldVector(headingDeg: number): { x: number; z: number } {
  const radians = normalizeHeadingDeg(headingDeg) * Math.PI / 180;
  return { x: Math.sin(radians), z: -Math.cos(radians) };
}

export function defaultVisibilityMaxDistanceM(project: Project): number {
  return Math.min(80, Math.hypot(project.grid.cols * project.grid.cellSizeM, project.grid.rows * project.grid.cellSizeM));
}

export function createDefaultVisibilityProbe(project: Project, cell: GridCellRef): VisibilityProbe {
  return {
    id: `probe-${project.id}-${cell.row}-${cell.col}`,
    row: cell.row,
    col: cell.col,
    eyeHeightM: 1.6,
    headingDeg: 0,
    horizontalFovDeg: 90,
    maxDistanceM: defaultVisibilityMaxDistanceM(project)
  };
}

export function validateVisibilityProbe(
  project: Project,
  placedUnits: PlacedSpaceUnit[],
  probe: VisibilityProbe
): string[] {
  const errors: string[] = [];
  const probeKey = key(probe);
  const allowed = new Set(resolveVisibilityAllowedCells(project).map(key));
  const blocked = new Set(project.grid.blockedCells.map(key));
  const context = buildEvaluationContext(project, { placedUnits });
  const occupied = new Set(context.cells.occupied.map(key));

  if (!Number.isInteger(probe.row) || !Number.isInteger(probe.col) || !allowed.has(probeKey)) errors.push("PROBE_CELL_NOT_ALLOWED");
  if (blocked.has(probeKey)) errors.push("PROBE_CELL_BLOCKED");
  if (occupied.has(probeKey)) errors.push("PROBE_CELL_OCCUPIED");
  if (!Number.isFinite(probe.eyeHeightM) || probe.eyeHeightM < 0.5 || probe.eyeHeightM > 3) errors.push("PROBE_EYE_HEIGHT_OUT_OF_RANGE");
  if (!Number.isFinite(probe.headingDeg)) errors.push("PROBE_HEADING_INVALID");
  if (!Number.isFinite(probe.horizontalFovDeg) || probe.horizontalFovDeg < 20 || probe.horizontalFovDeg > 180) errors.push("PROBE_FOV_OUT_OF_RANGE");
  const maximum = defaultVisibilityMaxDistanceM(project);
  if (!Number.isFinite(probe.maxDistanceM) || probe.maxDistanceM <= 0 || probe.maxDistanceM > maximum) errors.push("PROBE_DISTANCE_OUT_OF_RANGE");
  return errors;
}

type Obstacle = {
  placementId: string;
  heightM: number;
  permeability: number;
};

function obstacleMap(project: Project, placedUnits: PlacedSpaceUnit[]): Map<string, Obstacle> {
  const context = buildEvaluationContext(project, { placedUnits });
  const result = new Map<string, Obstacle>();
  for (const instance of context.instances) {
    const heightM = Math.max(0, instance.localZM + (instance.baseUnit.heightM ?? 0));
    const permeability = clamp(instance.evaluation?.visualPermeability ?? 0, 0, 1);
    for (const cell of instance.cells) {
      const current = result.get(key(cell));
      if (!current || heightM > current.heightM) {
        result.set(key(cell), { placementId: instance.placementId, heightM, permeability });
      }
    }
  }
  return result;
}

function classifyRay(options: {
  project: Project;
  probe: VisibilityProbe;
  headingDeg: number;
  obstacles: Map<string, Obstacle>;
  allowed: Set<string>;
}): VisibilityRayResult & { traversed: VisibilityCoverageCell[] } {
  const { project, probe, obstacles, allowed } = options;
  const origin = gridCellCenterToWorld(probe, project.grid.cellSizeM);
  const vector = headingToWorldVector(options.headingDeg);
  const stepM = project.grid.cellSizeM / 4;
  let transmission = 1;
  let visibleDistanceM = 0;
  let sampledDistanceM = 0;
  let blockingPlacementId: string | undefined;
  const traversed = new Map<string, VisibilityCoverageCell>();

  for (let distanceM = stepM; distanceM <= probe.maxDistanceM + 1e-9; distanceM += stepM) {
    const x = origin.x + vector.x * distanceM;
    const z = origin.z + vector.z * distanceM;
    const cell = {
      row: Math.floor(z / project.grid.cellSizeM),
      col: Math.floor(x / project.grid.cellSizeM)
    };
    sampledDistanceM = Math.min(distanceM, probe.maxDistanceM);
    if (!allowed.has(key(cell))) break;

    const obstacle = obstacles.get(key(cell));
    if (obstacle && obstacle.heightM > probe.eyeHeightM) {
      blockingPlacementId = obstacle.placementId;
      if (obstacle.permeability <= 0.15) {
        traversed.set(key(cell), { ...cell, classification: "blocked", visibilityRatio: visibleDistanceM / probe.maxDistanceM });
        break;
      }
      transmission *= obstacle.permeability;
    } else {
      visibleDistanceM = sampledDistanceM;
    }
    const classification: VisibilityRayClassification = transmission < 0.75 ? "partial" : "visible";
    traversed.set(key(cell), { ...cell, classification, visibilityRatio: clamp(transmission, 0, 1) });
  }

  let classification: VisibilityRayClassification;
  if (!blockingPlacementId && transmission >= 0.75) classification = "visible";
  else if (transmission < 0.75 || visibleDistanceM >= probe.maxDistanceM * 0.5) classification = "partial";
  else classification = "blocked";

  const endDistanceM = blockingPlacementId ? Math.max(stepM, sampledDistanceM) : Math.max(visibleDistanceM, sampledDistanceM);
  return {
    headingDeg: normalizeHeadingDeg(options.headingDeg),
    classification,
    visibleDistanceM: Math.min(visibleDistanceM, probe.maxDistanceM),
    sampledDistanceM: Math.min(sampledDistanceM, probe.maxDistanceM),
    end: {
      x: origin.x + vector.x * endDistanceM,
      z: origin.z + vector.z * endDistanceM
    },
    blockingPlacementId,
    traversed: [...traversed.values()]
  };
}

function mergeCoverageCells(rays: Array<VisibilityRayResult & { traversed: VisibilityCoverageCell[] }>): VisibilityCoverageCell[] {
  const priority: Record<VisibilityRayClassification, number> = { blocked: 1, partial: 2, visible: 3 };
  const cells = new Map<string, VisibilityCoverageCell>();
  for (const ray of rays) {
    for (const cell of ray.traversed) {
      const current = cells.get(key(cell));
      if (!current || priority[cell.classification] > priority[current.classification] || cell.visibilityRatio > current.visibilityRatio) {
        cells.set(key(cell), cell);
      }
    }
  }
  return [...cells.values()].sort((left, right) => left.row - right.row || left.col - right.col);
}

export function analyzeVisibilityProbe(
  project: Project,
  placedUnits: PlacedSpaceUnit[],
  input: VisibilityProbe
): VisibilityAnalysisResult {
  const probe = { ...input, headingDeg: normalizeHeadingDeg(input.headingDeg) };
  const validationWarnings = validateVisibilityProbe(project, placedUnits, probe);
  const provenance = {
    source: "heuristic" as const,
    method: "deterministic_2d_envelope_rays_v1",
    precision: {
      zh: "简化包络级启发式分析，不是法规级或测绘级结果。",
      en: "Simplified envelope-level heuristic analysis; not regulation- or survey-grade."
    },
    deterministic: true
  };
  if (validationWarnings.length > 0) {
    return {
      kind: "visibility-analysis",
      layerId: "visibility",
      analysisId: "visibility_probe_v1",
      formulaVersion: "platform_v2",
      status: "invalid",
      estimated: true,
      provenance,
      min: null,
      max: null,
      unit: "ratio",
      legend: { zh: "可见 / 部分可见 / 遮挡", en: "Visible / partial / blocked" },
      probe,
      rays: [],
      cells: [],
      warnings: validationWarnings
    };
  }

  const rayCount = Math.max(9, Math.ceil(probe.horizontalFovDeg / 5) + 1);
  const startHeading = probe.headingDeg - probe.horizontalFovDeg / 2;
  const obstacles = obstacleMap(project, placedUnits);
  const allowed = new Set(resolveVisibilityAllowedCells(project).map(key));
  const sampled = Array.from({ length: rayCount }, (_, index) => {
    const fraction = rayCount === 1 ? 0.5 : index / (rayCount - 1);
    return classifyRay({
      project,
      probe,
      headingDeg: startHeading + probe.horizontalFovDeg * fraction,
      obstacles,
      allowed
    });
  });
  const blockerCounts = new Map<string, number>();
  sampled.forEach((ray) => {
    if (ray.blockingPlacementId) blockerCounts.set(ray.blockingPlacementId, (blockerCounts.get(ray.blockingPlacementId) ?? 0) + 1);
  });
  const dominantBlockingPlacementId = [...blockerCounts]
    .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))[0]?.[0];
  const rays = sampled.map(({ traversed: _traversed, ...ray }) => ray);
  const ratios = rays.map((ray) => ray.visibleDistanceM / probe.maxDistanceM);

  return {
    kind: "visibility-analysis",
    layerId: "visibility",
    analysisId: "visibility_probe_v1",
    formulaVersion: "platform_v2",
    status: "estimated",
    estimated: true,
    provenance,
    min: ratios.length ? Math.min(...ratios) : null,
    max: ratios.length ? Math.max(...ratios) : null,
    unit: "ratio",
    legend: { zh: "可见 / 部分可见 / 遮挡", en: "Visible / partial / blocked" },
    probe,
    rays,
    cells: mergeCoverageCells(sampled),
    dominantBlockingPlacementId,
    warnings: ["VISIBILITY_SIMPLIFIED_ENVELOPE_HEURISTIC"]
  };
}
