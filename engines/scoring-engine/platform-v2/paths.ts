import type { DemandCategory, GridCellRef, IndicatorBreakdownItem } from "@/domain/types";
import type { DemandPoint, EvaluationContext } from "@/engines/evaluation-context";
import { shortestPath } from "@/engines/evaluation-context";
import type { ScoringParameterResolver } from "./parameters";
import { clamp01 } from "./math";

const CATEGORIES: DemandCategory[] = ["learning", "living", "health", "social", "commercial", "innovation"];
const cellKey = (cell: GridCellRef) => `${cell.row}:${cell.col}`;
const directedEdge = (a: GridCellRef, b: GridCellRef) => `${cellKey(a)}>${cellKey(b)}`;

export type DemandPath = {
  demand: DemandPoint;
  distanceM: number | null;
  cells: GridCellRef[];
  accessibility: number;
};

export type SharedPathEvaluation = {
  demandPaths: DemandPath[];
  validPaths: GridCellRef[][];
};

export function accessibilityFactor(distanceM: number | null, fullDistanceM: number, maxDistanceM: number): number {
  if (distanceM === null || distanceM >= maxDistanceM) return 0;
  if (distanceM <= fullDistanceM) return 1;
  return clamp01((maxDistanceM - distanceM) / (maxDistanceM - fullDistanceM));
}

export function buildSharedPathEvaluation(context: EvaluationContext, parameters: ScoringParameterResolver): SharedPathEvaluation {
  const fullDistanceM = parameters.getNumber("sa_full_distance_m");
  const maxDistanceM = parameters.getNumber("sa_max_distance_m");
  const demandPaths = context.demand.points.map((demand) => {
    const services = context.services.points.filter((service) => service.category === demand.category);
    let nearest: { distanceM: number; cells: GridCellRef[] } | undefined;
    for (const service of services) {
      const route = shortestPath(context.circulation.graph, demand.cell, service.cell);
      if (route && (!nearest || route.distanceM < nearest.distanceM)) nearest = route;
    }
    return {
      demand,
      distanceM: nearest?.distanceM ?? null,
      cells: nearest?.cells ?? [],
      accessibility: accessibilityFactor(nearest?.distanceM ?? null, fullDistanceM, maxDistanceM)
    };
  });
  return { demandPaths, validPaths: demandPaths.filter((item) => item.cells.length > 0).map((item) => item.cells) };
}

export function summarizeAccessibilityByCategory(paths: DemandPath[]): IndicatorBreakdownItem[] {
  return CATEGORIES.flatMap((category) => {
    const categoryPaths = paths.filter((path) => path.demand.category === category);
    if (categoryPaths.length === 0) return [];
    const reachable = categoryPaths.filter((path) => path.distanceM !== null);
    const averageDistance = reachable.length > 0 ? reachable.reduce((sum, path) => sum + (path.distanceM ?? 0), 0) / reachable.length : -1;
    const accessibleRate = categoryPaths.reduce((sum, path) => sum + path.accessibility, 0) / categoryPaths.length;
    return [
      { key: `${category}-distance`, labelZh: `${category}平均距离`, labelEn: `${category} average distance`, value: averageDistance, unit: "m" },
      { key: `${category}-accessibility`, labelZh: `${category}可达率`, labelEn: `${category} accessibility`, value: accessibleRate, unit: "ratio" }
    ];
  });
}

export type PathConflictSummary = {
  pathCount: number;
  potentialPairCount: number;
  crossingPairCount: number;
  overlapPairCount: number;
  oppositePairCount: number;
  weightedConflict: number;
  conflictRatio: number;
};

export function analyzePathConflicts(paths: GridCellRef[][], overlapWeight: number, oppositeWeight: number): PathConflictSummary {
  let crossingPairCount = 0;
  let overlapPairCount = 0;
  let oppositePairCount = 0;
  let weightedConflict = 0;
  for (let leftIndex = 0; leftIndex < paths.length; leftIndex += 1) {
    for (let rightIndex = leftIndex + 1; rightIndex < paths.length; rightIndex += 1) {
      const left = paths[leftIndex];
      const right = paths[rightIndex];
      const leftInterior = new Set(left.slice(1, -1).map(cellKey));
      const rightInterior = new Set(right.slice(1, -1).map(cellKey));
      const hasCrossing = [...leftInterior].some((item) => rightInterior.has(item));
      const leftEdges = new Set(left.slice(0, -1).map((cell, index) => directedEdge(cell, left[index + 1])));
      const rightEdges = new Set(right.slice(0, -1).map((cell, index) => directedEdge(cell, right[index + 1])));
      const rightReverseEdges = new Set(right.slice(0, -1).map((cell, index) => directedEdge(right[index + 1], cell)));
      const hasOverlap = [...leftEdges].some((edge) => rightEdges.has(edge));
      const hasOpposite = [...leftEdges].some((edge) => rightReverseEdges.has(edge));
      if (hasCrossing) crossingPairCount += 1;
      if (hasOverlap) overlapPairCount += 1;
      if (hasOpposite) oppositePairCount += 1;
      const pairWeight = Math.min(1, Math.max(hasCrossing ? 1 : 0, hasOverlap ? overlapWeight : 0, hasOpposite ? oppositeWeight : 0));
      weightedConflict += pairWeight;
    }
  }
  const potentialPairCount = paths.length * (paths.length - 1) / 2;
  return {
    pathCount: paths.length,
    potentialPairCount,
    crossingPairCount,
    overlapPairCount,
    oppositePairCount,
    weightedConflict,
    conflictRatio: potentialPairCount > 0 ? weightedConflict / potentialPairCount : 0
  };
}