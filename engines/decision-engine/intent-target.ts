import type { DecisionContext, IntentTargetAggregate, TargetRegionSnapshot } from "@/domain/decision";
import type { DecisionIntent } from "@/domain/decision-assistant";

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

function directionCells(surfaces: GridCell[], direction: "北侧" | "南侧" | "东侧" | "西侧", northAngleDeg = 0) {
  if (surfaces.length === 0) return [];
  const centerRow = surfaces.reduce((sum, cell) => sum + cell.row, 0) / surfaces.length;
  const centerCol = surfaces.reduce((sum, cell) => sum + cell.col, 0) / surfaces.length;
  const radians = (northAngleDeg * Math.PI) / 180;
  const north = { row: -Math.cos(radians), col: Math.sin(radians) };
  const east = { row: Math.sin(radians), col: Math.cos(radians) };
  const vector = direction === "北侧" ? north : direction === "南侧" ? { row: -north.row, col: -north.col } : direction === "东侧" ? east : { row: -east.row, col: -east.col };
  const ranked = [...surfaces].sort((left, right) => {
    const leftProjection = (left.row - centerRow) * vector.row + (left.col - centerCol) * vector.col;
    const rightProjection = (right.row - centerRow) * vector.row + (right.col - centerCol) * vector.col;
    return rightProjection - leftProjection || left.row - right.row || left.col - right.col;
  });
  return ranked.slice(0, Math.max(1, Math.ceil(surfaces.length / 3)));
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
  const surfaces = stableCells(context.grid.surfaces.filter((cell) => cell.analysisEnabled && cell.surface !== "outside").map(({ row, col }) => ({ row, col })));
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

  const direction = requirement.match(/[北南东西]侧/)?.[0] as "北侧" | "南侧" | "东侧" | "西侧" | undefined;
  if (direction) {
    if (surfaces.length === 0) return { cells: [], issueKind: "region_unavailable", clarification: `当前场地没有可用于${direction}分析的网格。` };
    return finish(context, { targetType: "direction", label: direction, source: "geometry", cells: directionCells(surfaces, direction, context.grid.northAngleDeg) });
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

export function resolveDecisionIntentTarget(context: DecisionContext, intent: DecisionIntent): IntentTargetResolution {
  const surfaces = stableCells(context.grid.surfaces.filter((cell) => cell.analysisEnabled && cell.surface !== "outside").map(({ row, col }) => ({ row, col })));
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
    const directions: Record<string, "北侧" | "南侧" | "东侧" | "西侧"> = { north: "北侧", south: "南侧", east: "东侧", west: "西侧" };
    const direction = directions[requestedRegionId];
    if (direction) {
      if (surfaces.length === 0) return { cells: [], issueKind: "region_unavailable", clarification: `当前场地没有可用于${direction}分析的网格。` };
      return finish(context, { targetType: "direction", label: direction, source: "geometry", cells: directionCells(surfaces, direction, context.grid.northAngleDeg) });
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
