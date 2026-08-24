import type { DecisionContext, IntentTargetAggregate, TargetRegionSnapshot } from "@/domain/decision";
import type { DecisionIntent } from "@/domain/decision-assistant";
import { cardinalDirectionLabel, resolveExplicitSpatialAnchor, type CardinalDirection } from "./spatial-direction";

export type IntentTargetResolution = {
  aggregate?: IntentTargetAggregate;
  region?: TargetRegionSnapshot;
  cells: Array<{ row: number; col: number }>;
  clarification?: string;
  issueKind?: "clarification" | "region_unavailable";
};

type GridCell = { row: number; col: number };

function cellKey(row: number, col: number) {
  return `${row}:${col}`;
}

function includesAny(value: string, words: string[]) {
  return words.some((word) => value.includes(word));
}

function stableCells(cells: GridCell[]) {
  return [...new Map(cells.map((cell) => [cellKey(cell.row, cell.col), cell])).values()]
    .sort((left, right) => left.row - right.row || left.col - right.col);
}

function directionCells(surfaces: GridCell[], direction: CardinalDirection, northAngleDeg = 0) {
  if (surfaces.length === 0) return [];
  const centerRow = surfaces.reduce((sum, cell) => sum + cell.row, 0) / surfaces.length;
  const centerCol = surfaces.reduce((sum, cell) => sum + cell.col, 0) / surfaces.length;
  const radians = (northAngleDeg * Math.PI) / 180;
  const north = { row: -Math.cos(radians), col: Math.sin(radians) };
  const east = { row: Math.sin(radians), col: Math.cos(radians) };
  const south = { row: -north.row, col: -north.col };
  const west = { row: -east.row, col: -east.col };
  const vector = ({
    north,
    northeast: { row: north.row + east.row, col: north.col + east.col },
    east,
    southeast: { row: south.row + east.row, col: south.col + east.col },
    south,
    southwest: { row: south.row + west.row, col: south.col + west.col },
    west,
    northwest: { row: north.row + west.row, col: north.col + west.col }
  } satisfies Record<CardinalDirection, GridCell>)[direction];
  const projected = surfaces.map((cell) => ({
    cell,
    value: (cell.row - centerRow) * vector.row + (cell.col - centerCol) * vector.col
  }));
  const min = Math.min(...projected.map((item) => item.value));
  const max = Math.max(...projected.map((item) => item.value));
  const selected = projected.filter((item) => item.value >= min + ((max - min) * 2) / 3).map((item) => item.cell);
  if (selected.length > 0) return stableCells(selected);
  return stableCells(projected.sort((left, right) => right.value - left.value || left.cell.row - right.cell.row || left.cell.col - right.cell.col).slice(0, 1).map((item) => item.cell));
}

function centralCells(surfaces: GridCell[]) {
  if (surfaces.length === 0) return [];
  const minRow = Math.min(...surfaces.map((cell) => cell.row));
  const maxRow = Math.max(...surfaces.map((cell) => cell.row));
  const minCol = Math.min(...surfaces.map((cell) => cell.col));
  const maxCol = Math.max(...surfaces.map((cell) => cell.col));
  const rowSpan = maxRow - minRow + 1;
  const colSpan = maxCol - minCol + 1;
  const middle = surfaces.filter((cell) => {
    const rowCentre = (cell.row - minRow + 0.5) / rowSpan;
    const colCentre = (cell.col - minCol + 0.5) / colSpan;
    return rowCentre >= 1 / 3 && rowCentre < 2 / 3 && colCentre >= 1 / 3 && colCentre < 2 / 3;
  });
  if (middle.length > 0) return stableCells(middle);
  const centreRow = (minRow + maxRow) / 2;
  const centreCol = (minCol + maxCol) / 2;
  const nearest = [...surfaces].sort((left, right) => Math.hypot(left.row - centreRow, left.col - centreCol) - Math.hypot(right.row - centreRow, right.col - centreCol) || left.row - right.row || left.col - right.col)[0];
  if (!nearest) return [];
  const neighbourhood = surfaces.filter((cell) => Math.abs(cell.row - nearest.row) <= 1 && Math.abs(cell.col - nearest.col) <= 1);
  return stableCells(neighbourhood.length ? neighbourhood : [nearest]);
}

function targetNeighborhood(surfaces: GridCell[], row: number, col: number, radius: number) {
  return stableCells(surfaces.filter((cell) => Math.hypot(cell.row - row, cell.col - col) <= radius));
}

export function buildIntentTargetAggregate(context: DecisionContext, region: TargetRegionSnapshot): IntentTargetAggregate {
  const keys = new Set(region.cells.map((cell) => cellKey(cell.row, cell.col)));
  const global = Object.fromEntries(context.analysisResults.map((summary) => [summary.layerId, summary.aggregate ?? {
    value: typeof summary.summary.overallScore === "number" ? summary.summary.overallScore : null,
    unit: typeof summary.summary.unit === "string" ? summary.summary.unit : "",
    cellCount: typeof summary.summary.cellCount === "number" ? summary.summary.cellCount : 0
  }]));
  const layers = Object.fromEntries(context.analysisResults.map((summary) => {
    const values = (summary.cells ?? []).filter((cell) => keys.has(cellKey(cell.row, cell.col))).map((cell) => cell.value);
    return [summary.layerId, {
      value: values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null,
      unit: summary.aggregate?.unit ?? (typeof summary.summary.unit === "string" ? summary.summary.unit : ""),
      cellCount: values.length
    }];
  }));
  return {
    targetType: region.targetType,
    label: region.label,
    cells: region.cells,
    layers,
    global,
    evidence: [{ kind: "computed", label: "目标区域分析网格", value: region.cells.length, unit: "个" }]
  };
}

function finish(context: DecisionContext, region: TargetRegionSnapshot): IntentTargetResolution {
  const cells = stableCells(region.cells);
  const normalized = { ...region, cells };
  return { cells, region: normalized, aggregate: buildIntentTargetAggregate(context, normalized) };
}

export function resolveIntentTarget(context: DecisionContext, requirement: string): IntentTargetResolution {
  const surfaces = stableCells(context.grid.surfaces.filter((cell) => cell.surface !== "outside").map(({ row, col }) => ({ row, col })));
  const validKeys = new Set(surfaces.map((cell) => cellKey(cell.row, cell.col)));
  const named = [...(context.targetRegions ?? [])]
    .sort((left, right) => (left.source === right.source ? left.id.localeCompare(right.id) : left.source === "project" ? -1 : 1))
    .find((region) => [region.name.zh, region.name.en, ...region.aliases].some((name) => name && requirement.toLocaleLowerCase().includes(name.toLocaleLowerCase())));
  if (named) {
    const cells = named.cells.filter((cell) => validKeys.has(cellKey(cell.row, cell.col)));
    if (cells.length === 0) return { cells: [], issueKind: "region_unavailable", clarification: `目标区域“${named.name.zh}”没有可分析网格。` };
    return finish(context, { targetType: includesAny(requirement, ["中央", "中心"]) ? "central" : "direction", label: named.name.zh, source: named.source, cells });
  }

  if (includesAny(requirement, ["中央区域", "中心区域", "中央"])) {
    if (surfaces.length === 0) return { cells: [], issueKind: "region_unavailable", clarification: "当前场地没有可用于中央区域分析的网格。" };
    return finish(context, { targetType: "central", label: "中央区域", source: "geometry", cells: centralCells(surfaces) });
  }

  const explicitDirection = resolveExplicitSpatialAnchor(requirement, context.grid.northAngleDeg);
  if (explicitDirection) {
    const label = explicitDirection.source === "viewport-relative"
      ? `${explicitDirection.matchedText}（${cardinalDirectionLabel(explicitDirection.cardinalDirection)}）`
      : cardinalDirectionLabel(explicitDirection.cardinalDirection);
    if (surfaces.length === 0) return { cells: [], issueKind: "region_unavailable", clarification: `当前场地没有可用于${label}分析的网格。` };
    return finish(context, { targetType: "direction", label, source: "geometry", cells: directionCells(surfaces, explicitDirection.cardinalDirection, context.grid.northAngleDeg) });
  }
  if (requirement.includes("入口附近")) return { cells: [], issueKind: "clarification", clarification: "当前项目没有可信的入口数据，请指定入口网格或选择其他空间范围。" };

  const requestedCode = requirement.match(/\b[A-Z]+[1-9][0-9]*\b/)?.[0];
  const matches = requestedCode ? context.placements.filter((item) => item.displayCode === requestedCode) : [];
  if (requestedCode && matches.length > 1) return { cells: [], issueKind: "clarification", clarification: `${requestedCode} 对应多个空间单元，请进一步指定。` };
  const placement = requestedCode ? matches[0] : context.selectedPlacementId ? context.placements.find((item) => item.id === context.selectedPlacementId) : undefined;
  if (requestedCode && !placement) return { cells: [], issueKind: "clarification", clarification: `未找到正式显示代号 ${requestedCode}。` };
  if (placement && (requestedCode || includesAny(requirement, ["附近", "周边"]))) {
    const radius = Math.max(1, Math.ceil(10 / context.grid.cellSizeM));
    const cells = targetNeighborhood(surfaces, placement.row, placement.col, radius);
    if (cells.length === 0) return { cells: [], issueKind: "region_unavailable", clarification: "目标单元周边没有可分析网格。" };
    return finish(context, { targetType: requestedCode ? "space-unit" : "selected-placement", label: requestedCode ? `${requestedCode} 周边` : "当前选中对象周边", source: "geometry", cells });
  }
  return { cells: [] };
}

export type WeakRegionBias = {
  snapshot: TargetRegionSnapshot;
  reason: string;
};

const BAND_DIRECTIONS: CardinalDirection[] = ["north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest"];

/**
 * Data-driven weak-region selection for requests that did not name a region.
 * The analysis grid is subdivided into the same geometric bands the assistant
 * already understands (八方位 + 中央区域), and the band where the requested
 * metric currently performs worst is returned as a soft search bias. This is
 * NOT a hard region anchor: candidate generation still enumerates the whole
 * canvas, the weak band only re-orders the evaluation budget.
 */
export function selectWeakRegionForMetric(
  context: DecisionContext,
  metricId: string,
  direction: "increase" | "decrease" | "preserve" | "assess",
  metricLabel?: string
): WeakRegionBias | undefined {
  // The visibility analysis layer serves the "visual-permeability" metric.
  const layerId = metricId === "visual-permeability" ? "visibility" : metricId;
  const analysis = context.analysisResults.find((result) => result.layerId === layerId);
  if (!analysis || (analysis.cells?.length ?? 0) === 0) return undefined;
  const surfaces = stableCells(context.grid.surfaces.filter((cell) => cell.surface !== "outside").map(({ row, col }) => ({ row, col })));
  if (surfaces.length === 0) return undefined;
  const bands: Array<{ snapshot: TargetRegionSnapshot }> = BAND_DIRECTIONS.map((bandDirection) => ({
    snapshot: {
      targetType: "direction",
      label: cardinalDirectionLabel(bandDirection),
      source: "geometry",
      cells: directionCells(surfaces, bandDirection, context.grid.northAngleDeg)
    }
  }));
  bands.push({ snapshot: { targetType: "central", label: "中央区域", source: "geometry", cells: centralCells(surfaces) } });
  const stats = bands
    .map(({ snapshot }) => {
      const keys = new Set(snapshot.cells.map((cell) => cellKey(cell.row, cell.col)));
      const values = (analysis.cells ?? []).filter((cell) => keys.has(cellKey(cell.row, cell.col))).map((cell) => cell.value);
      return { snapshot, average: values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null };
    })
    .filter((item): item is { snapshot: TargetRegionSnapshot; average: number } => item.average !== null);
  if (stats.length < 2) return undefined;
  const spread = Math.max(...stats.map((item) => item.average)) - Math.min(...stats.map((item) => item.average));
  if (spread < 1e-6) return undefined;
  const weakest = [...stats].sort((left, right) =>
    (left.average - right.average) * (direction === "decrease" ? -1 : 1)
    || left.snapshot.label.localeCompare(right.snapshot.label))[0];
  const globalValue = analysis.aggregate?.value ?? null;
  const unit = analysis.aggregate?.unit ?? "";
  const label = metricLabel ?? metricId;
  const below = globalValue !== null && weakest.average < globalValue - 1e-9;
  const above = globalValue !== null && weakest.average > globalValue + 1e-9;
  const tendency = below ? "偏低" : above ? "偏高" : direction === "decrease" ? "偏高" : "偏低";
  const relation = below ? "低于" : above ? "高于" : "接近";
  const gapText = globalValue !== null
    ? `区域均值 ${weakest.average.toFixed(1)}${unit}，${relation}全场均值 ${globalValue.toFixed(1)}${unit}`
    : `区域均值 ${weakest.average.toFixed(1)}${unit}`;
  const reason = `你未指定区域，我按数据优先考察${weakest.snapshot.label}：该区域“${label}”${tendency}（${gapText}），是当前改善空间最大的区域。`;
  return { snapshot: weakest.snapshot, reason };
}

export function resolveDecisionIntentTarget(context: DecisionContext, intent: DecisionIntent): IntentTargetResolution {
  const surfaces = stableCells(context.grid.surfaces.filter((cell) => cell.surface !== "outside").map(({ row, col }) => ({ row, col })));
  const validKeys = new Set(surfaces.map((cell) => cellKey(cell.row, cell.col)));
  const requestedRegionId = intent.regionIds[0] ?? intent.goals.find((goal) => goal.regionId)?.regionId;
  if (requestedRegionId) {
    const named = [...(context.targetRegions ?? [])]
      .sort((left, right) => (left.source === right.source ? left.id.localeCompare(right.id) : left.source === "project" ? -1 : 1))
      .find((region) => region.id === requestedRegionId);
    if (named) {
      const cells = named.cells.filter((cell) => validKeys.has(cellKey(cell.row, cell.col)));
      if (cells.length === 0) return { cells: [], issueKind: "region_unavailable", clarification: `目标区域“${named.name.zh}”没有可分析网格。` };
      return finish(context, { targetType: "direction", label: named.name.zh, source: named.source, cells });
    }
    if (requestedRegionId === "central") {
      if (surfaces.length === 0) return { cells: [], issueKind: "region_unavailable", clarification: "当前场地没有可用于中央区域分析的网格。" };
      return finish(context, { targetType: "central", label: "中央区域", source: "geometry", cells: centralCells(surfaces) });
    }
    const directions = new Set<CardinalDirection>(["north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest"]);
    if (directions.has(requestedRegionId as CardinalDirection)) {
      const direction = requestedRegionId as CardinalDirection;
      const label = cardinalDirectionLabel(direction);
      if (surfaces.length === 0) return { cells: [], issueKind: "region_unavailable", clarification: `当前场地没有可用于${label}分析的网格。` };
      return finish(context, { targetType: "direction", label, source: "geometry", cells: directionCells(surfaces, direction, context.grid.northAngleDeg) });
    }
    if (requestedRegionId === "entrance") return { cells: [], issueKind: "clarification", clarification: "当前项目没有可信的入口数据，请指定其他空间范围。" };
    const neighborhoodCode = requestedRegionId.startsWith("near-") ? requestedRegionId.slice(5).toLocaleUpperCase() : undefined;
    const selected = requestedRegionId === "selected-neighborhood"
      ? context.placements.find((placement) => placement.id === context.selectedPlacementId)
      : neighborhoodCode ? context.placements.find((placement) => placement.displayCode === neighborhoodCode) : undefined;
    if (selected) {
      const radius = Math.max(1, Math.ceil(10 / context.grid.cellSizeM));
      const cells = targetNeighborhood(surfaces, selected.row, selected.col, radius);
      if (cells.length === 0) return { cells: [], issueKind: "region_unavailable", clarification: "目标单元周边没有可分析网格。" };
      return finish(context, { targetType: neighborhoodCode ? "space-unit" : "selected-placement", label: neighborhoodCode ? `${neighborhoodCode} 周边` : "当前选中对象周边", source: "geometry", cells });
    }
  }
  return { cells: [] };
}
