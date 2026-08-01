import type {
  BaseUnit,
  BaseUnitEvaluation,
  CardinalDirection,
  DemandCategory,
  DesignLayout,
  GridCellRef,
  PlacedSpaceUnit,
  Project,
  SpaceUnit
} from "@/domain/types";
import { combineRotationDeg } from "@/engines/composition-engine";
import { getPlacedCells } from "@/engines/geometry-engine";
import { getRectFootprintCells, getRotatedLocalCells, normalizeRotationDeg } from "@/engines/grid-edit-engine";
import { resolveAnalysisSurfaceCells } from "@/engines/grid-surface-engine";

const DEMAND_CATEGORIES: DemandCategory[] = ["learning", "living", "health", "social", "commercial", "innovation"];
const DIRECTIONS: CardinalDirection[] = ["N", "E", "S", "W"];
const key = (cell: GridCellRef) => `${cell.row}:${cell.col}`;

export type EvaluationInstance = {
  instanceId: string;
  placementId: string;
  parentSpaceUnitId?: string;
  baseUnitId: string;
  baseUnit: BaseUnit;
  row: number;
  col: number;
  localZM: number;
  rotationDeg: 0 | 90 | 180 | 270;
  cells: GridCellRef[];
  entranceCell: GridCellRef;
  circulationPortCells: GridCellRef[];
  evaluation?: BaseUnitEvaluation;
  spaceUnitMetrics: Record<string, number>;
};

export type DemandPoint = { instanceId: string; category: DemandCategory; mass: number; cell: GridCellRef };
export type ServicePoint = { instanceId: string; category: DemandCategory; cell: GridCellRef };

export type WalkableGraph = {
  nodes: Set<string>;
  adjacency: Map<string, Array<{ key: string; costM: number }>>;
};

export type EvaluationContext = {
  site: {
    areaM2: number;
    effectiveDevelopableAreaM2: number;
    rows: number;
    cols: number;
    cellSizeM: number;
    northAngleDeg: number;
    latitude: number;
    longitude: number;
    timezone: string;
    utcOffsetHours: number;
  };
  instances: EvaluationInstance[];
  cells: {
    allowed: GridCellRef[];
    analysisSurface: GridCellRef[];
    blocked: GridCellRef[];
    occupied: GridCellRef[];
    building: GridCellRef[];
    landscape: GridCellRef[];
    walkable: GridCellRef[];
    publicAndPath: GridCellRef[];
    explicitPublic: GridCellRef[];
    explicitPath: GridCellRef[];
    courtyard: GridCellRef[];
  };
  areas: {
    occupiedAreaM2: number;
    buildingFootprintAreaM2: number;
    floorAreaM2: number;
    greenAreaM2: number;
    publicOpenAreaM2: number;
  };
  demand: { categoryTotals: Record<DemandCategory, number>; points: DemandPoint[] };
  services: { points: ServicePoint[] };
  circulation: { graph: WalkableGraph };
  counts: { buildingTypes: Record<"A" | "B" | "C" | "D" | "E" | "F", number>; culturalSymbols: number };
  warnings: string[];
};

function uniqueCells(cells: GridCellRef[]): GridCellRef[] {
  return [...new Map(cells.map((cell) => [key(cell), cell])).values()];
}

function roleCellGroup(role?: string): "explicitPublic" | "explicitPath" | "courtyard" | undefined {
  const normalized = role?.trim().toLowerCase();
  if (!normalized) return undefined;
  if (["explicit_public", "public", "open"].includes(normalized)) return "explicitPublic";
  if (["explicit_path", "path"].includes(normalized)) return "explicitPath";
  if (normalized === "courtyard") return "courtyard";
  return undefined;
}

function rotateDirection(direction: CardinalDirection, rotationDeg: number): CardinalDirection {
  return DIRECTIONS[(DIRECTIONS.indexOf(direction) + normalizeRotationDeg(rotationDeg) / 90) % DIRECTIONS.length];
}

function adjacentCell(cell: GridCellRef, direction: CardinalDirection): GridCellRef {
  if (direction === "N") return { row: cell.row - 1, col: cell.col };
  if (direction === "E") return { row: cell.row, col: cell.col + 1 };
  if (direction === "S") return { row: cell.row + 1, col: cell.col };
  return { row: cell.row, col: cell.col - 1 };
}

function resolveEntranceCell(instanceCells: GridCellRef[], evaluation: BaseUnitEvaluation | undefined, rotationDeg: number): GridCellRef {
  const center = instanceCells[Math.floor(instanceCells.length / 2)] ?? { row: 0, col: 0 };
  if (!evaluation) return center;
  const direction = rotateDirection(evaluation.primaryEntranceEdge, rotationDeg);
  const sorted = [...instanceCells].sort((a, b) => a.row - b.row || a.col - b.col);
  let edgeCells = sorted;
  if (direction === "N") edgeCells = sorted.filter((cell) => cell.row === Math.min(...sorted.map((item) => item.row)));
  if (direction === "S") edgeCells = sorted.filter((cell) => cell.row === Math.max(...sorted.map((item) => item.row)));
  if (direction === "W") edgeCells = sorted.filter((cell) => cell.col === Math.min(...sorted.map((item) => item.col)));
  if (direction === "E") edgeCells = sorted.filter((cell) => cell.col === Math.max(...sorted.map((item) => item.col)));
  const offset = direction === "N" || direction === "S" ? evaluation.entranceColOffset : evaluation.entranceRowOffset;
  const selected = edgeCells[Math.round(Math.max(0, Math.min(1, offset)) * Math.max(0, edgeCells.length - 1))] ?? center;
  return adjacentCell(selected, direction);
}

function resolvePortCells(instanceCells: GridCellRef[], evaluation: BaseUnitEvaluation | undefined, rotationDeg: number): GridCellRef[] {
  if (!evaluation) return [];
  return uniqueCells(evaluation.circulationPorts.map((port) => {
    const direction = rotateDirection(port, rotationDeg);
    const sorted = [...instanceCells].sort((a, b) => a.row - b.row || a.col - b.col);
    if (direction === "N") return adjacentCell(sorted.reduce((a, b) => a.row <= b.row ? a : b), direction);
    if (direction === "S") return adjacentCell(sorted.reduce((a, b) => a.row >= b.row ? a : b), direction);
    if (direction === "W") return adjacentCell(sorted.reduce((a, b) => a.col <= b.col ? a : b), direction);
    return adjacentCell(sorted.reduce((a, b) => a.col >= b.col ? a : b), direction);
  }));
}

function resolveSpaceUnitInstances(project: Project, placed: PlacedSpaceUnit, unit: SpaceUnit, warnings: string[]): EvaluationInstance[] {
  return unit.composition.flatMap((component) => {
    const baseUnit = project.baseUnits.find((candidate) => candidate.id === component.baseUnitId);
    if (!baseUnit) {
      warnings.push(`Missing Base Unit ${component.baseUnitId} for ${unit.id}`);
      return [];
    }
    const transformedOffset = getRotatedLocalCells(
      [{ row: component.offset.y, col: component.offset.x }],
      unit.footprint,
      placed.rotationDeg
    )[0];
    const row = placed.row + transformedOffset.row;
    const col = placed.col + transformedOffset.col;
    const rotationDeg = combineRotationDeg(placed.rotationDeg, component.rotationDeg);
    const localCells = getRotatedLocalCells(getRectFootprintCells(baseUnit.footprint), baseUnit.footprint, rotationDeg);
    const cells = localCells.map((cell) => ({ row: row + cell.row, col: col + cell.col }));
    const entranceCell = baseUnit.category === "landscape"
      ? cells[Math.floor(cells.length / 2)]
      : resolveEntranceCell(cells, baseUnit.evaluation, rotationDeg);
    return [{
      instanceId: `${placed.id}:${component.instanceId}`,
      placementId: placed.id,
      parentSpaceUnitId: unit.id,
      baseUnitId: baseUnit.id,
      baseUnit,
      row,
      col,
      localZM: component.z,
      rotationDeg,
      cells,
      entranceCell,
      circulationPortCells: resolvePortCells(cells, baseUnit.evaluation, rotationDeg),
      evaluation: baseUnit.evaluation,
      spaceUnitMetrics: unit.metrics
    }];
  });
}

function createWalkableGraph(cells: GridCellRef[], cellSizeM: number): WalkableGraph {
  const nodes = new Set(cells.map(key));
  const adjacency = new Map<string, Array<{ key: string; costM: number }>>();
  for (const cell of cells) {
    const neighbors = [
      { row: cell.row - 1, col: cell.col }, { row: cell.row + 1, col: cell.col },
      { row: cell.row, col: cell.col - 1 }, { row: cell.row, col: cell.col + 1 }
    ].filter((candidate) => nodes.has(key(candidate))).map((candidate) => ({ key: key(candidate), costM: cellSizeM }));
    adjacency.set(key(cell), neighbors);
  }
  return { nodes, adjacency };
}

export function buildEvaluationContext(project: Project, layout: Pick<DesignLayout, "placedUnits">): EvaluationContext {
  const warnings: string[] = [];
  const blockedKeys = new Set(project.grid.blockedCells.map(key));
  const analysisSurface = resolveAnalysisSurfaceCells(project);
  const generatedAllowed = Array.from({ length: project.grid.rows * project.grid.cols }, (_, index) => ({
    row: Math.floor(index / project.grid.cols), col: index % project.grid.cols
  }));
  const configuredAllowed = project.grid.allowedCells.length > 0 ? project.grid.allowedCells : generatedAllowed;
  const allowed = uniqueCells(configuredAllowed).filter((cell) => cell.row >= 0 && cell.col >= 0 && cell.row < project.grid.rows && cell.col < project.grid.cols && !blockedKeys.has(key(cell)));
  if (allowed.length === 0) warnings.push("INVALID_SITE_BOUNDARY");

  const placedWithUnits = layout.placedUnits.flatMap((placed) => {
    const unit = project.spaceUnits.find((candidate) => candidate.id === placed.spaceUnitId);
    if (!unit) {
      warnings.push(`Missing Space Unit ${placed.spaceUnitId}`);
      return [];
    }
    return [{ placed, unit }];
  });
  const instances = placedWithUnits.flatMap(({ placed, unit }) => resolveSpaceUnitInstances(project, placed, unit, warnings));
  const occupied = uniqueCells(placedWithUnits.flatMap(({ placed, unit }) => getPlacedCells(unit, placed)));
  const building = uniqueCells(instances.filter((instance) => instance.baseUnit.category === "building").flatMap((instance) => instance.cells));
  const landscape = uniqueCells(instances.filter((instance) => instance.baseUnit.category === "landscape").flatMap((instance) => instance.cells));
  const buildingKeys = new Set(building.map(key));
  const roleCells = placedWithUnits.reduce((result, { placed, unit }) => {
    for (const cell of unit.simulationGeometry.footprintCells) {
      const group = roleCellGroup(cell.role);
      if (!group) continue;
      const rotated = getRotatedLocalCells([cell], unit.footprint, placed.rotationDeg)[0];
      result[group].push({ row: placed.row + rotated.row, col: placed.col + rotated.col });
    }
    return result;
  }, { explicitPublic: [] as GridCellRef[], explicitPath: [] as GridCellRef[], courtyard: [] as GridCellRef[] });
  const explicitPublic = uniqueCells(roleCells.explicitPublic);
  const explicitPath = uniqueCells(roleCells.explicitPath);
  const courtyard = uniqueCells(roleCells.courtyard);
  const occupiedRoleCells = uniqueCells([...explicitPublic, ...explicitPath, ...courtyard]);
  const walkable = uniqueCells([
    ...allowed.filter((cell) => !buildingKeys.has(key(cell))),
    ...occupiedRoleCells,
    ...instances.flatMap((instance) => [instance.entranceCell, ...instance.circulationPortCells])
  ]).filter((cell) => cell.row >= 0 && cell.col >= 0 && cell.row < project.grid.rows && cell.col < project.grid.cols && !blockedKeys.has(key(cell)));
  const publicAndPath = uniqueCells([...explicitPublic, ...explicitPath, ...courtyard, ...landscape]);
  const cellAreaM2 = project.grid.cellSizeM ** 2;

  const areas = instances.reduce((result, instance) => {
    const evaluation = instance.evaluation;
    if (!evaluation) return result;
    const siteArea = Math.max(0, evaluation.siteAreaM2);
    result.floorAreaM2 += Math.max(0, evaluation.floorAreaM2 ?? 0);
    result.greenAreaM2 += Math.min(siteArea, Math.max(0, siteArea * evaluation.greenRatio));
    result.publicOpenAreaM2 += Math.min(siteArea, Math.max(0, siteArea * evaluation.publicRatio));
    return result;
  }, { occupiedAreaM2: occupied.length * cellAreaM2, buildingFootprintAreaM2: building.length * cellAreaM2, floorAreaM2: 0, greenAreaM2: 0, publicOpenAreaM2: 0 });

  const categoryTotals: Record<DemandCategory, number> = { learning: 0, living: 0, health: 0, social: 0, commercial: 0, innovation: 0 };
  const demandPoints: DemandPoint[] = [];
  const servicePoints: ServicePoint[] = [];
  const buildingTypes = { A: 0, B: 0, C: 0, D: 0, E: 0, F: 0 };
  let culturalSymbols = 0;
  for (const instance of instances) {
    const evaluation = instance.evaluation;
    if (!evaluation) continue;
    for (const category of DEMAND_CATEGORIES) {
      const mass = evaluation.siteAreaM2 * evaluation.demandShares[category];
      categoryTotals[category] += mass;
      if (mass > 0) demandPoints.push({ instanceId: instance.instanceId, category, mass, cell: instance.entranceCell });
    }
    for (const category of evaluation.serviceTags) servicePoints.push({ instanceId: instance.instanceId, category, cell: instance.entranceCell });
    culturalSymbols += evaluation.culturalSymbolCount;
    if (instance.baseUnit.category === "building") {
      const code = instance.baseUnit.code;
      if (code === "A" || code === "B" || code === "C" || code === "D" || code === "E" || code === "F") buildingTypes[code] += 1;
    }
  }

  return {
    site: {
      areaM2: project.site.areaM2 ?? project.site.widthM * project.site.heightM,
      effectiveDevelopableAreaM2: allowed.length * cellAreaM2,
      rows: project.grid.rows,
      cols: project.grid.cols,
      cellSizeM: project.grid.cellSizeM,
      northAngleDeg: project.site.northAngleDeg,
      latitude: project.site.latitudeWgs84Approx ?? 0,
      longitude: project.site.longitudeWgs84Approx ?? 0,
      timezone: project.site.timezone ?? "",
      utcOffsetHours: project.site.utcOffsetHours ?? 0
    },
    instances,
    cells: { allowed, analysisSurface, blocked: project.grid.blockedCells, occupied, building, landscape, walkable, publicAndPath, explicitPublic, explicitPath, courtyard },
    areas,
    demand: { categoryTotals, points: demandPoints },
    services: { points: servicePoints },
    circulation: { graph: createWalkableGraph(walkable, project.grid.cellSizeM) },
    counts: { buildingTypes, culturalSymbols },
    warnings
  };
}

export function shortestPath(graph: WalkableGraph, start: GridCellRef, end: GridCellRef): { distanceM: number; cells: GridCellRef[] } | undefined {
  const startKey = key(start);
  const endKey = key(end);
  if (!graph.nodes.has(startKey) || !graph.nodes.has(endKey)) return undefined;
  const distances = new Map<string, number>([[startKey, 0]]);
  const previous = new Map<string, string>();
  const pending = new Set(graph.nodes);
  while (pending.size > 0) {
    let current: string | undefined;
    let currentDistance = Number.POSITIVE_INFINITY;
    for (const candidate of pending) {
      const distance = distances.get(candidate) ?? Number.POSITIVE_INFINITY;
      if (distance < currentDistance) { current = candidate; currentDistance = distance; }
    }
    if (!current || currentDistance === Number.POSITIVE_INFINITY) break;
    pending.delete(current);
    if (current === endKey) break;
    for (const edge of graph.adjacency.get(current) ?? []) {
      const nextDistance = currentDistance + edge.costM;
      if (nextDistance < (distances.get(edge.key) ?? Number.POSITIVE_INFINITY)) {
        distances.set(edge.key, nextDistance);
        previous.set(edge.key, current);
      }
    }
  }
  const distanceM = distances.get(endKey);
  if (distanceM === undefined) return undefined;
  const pathKeys = [endKey];
  while (pathKeys[0] !== startKey) {
    const parent = previous.get(pathKeys[0]);
    if (!parent) return undefined;
    pathKeys.unshift(parent);
  }
  return { distanceM, cells: pathKeys.map((item) => { const [row, col] = item.split(":").map(Number); return { row, col }; }) };
}