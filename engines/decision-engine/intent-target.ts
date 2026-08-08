import type { DecisionContext, IntentTargetAggregate } from "@/domain/decision";

export type IntentTargetResolution = {
  aggregate?: IntentTargetAggregate;
  cells: Array<{ row: number; col: number }>;
  clarification?: string;
};

type GridCell = { row: number; col: number };

function cellKey(row: number, col: number) {
  return row + ":" + col;
}

function includesAny(value: string, words: string[]) {
  return words.some((word) => value.includes(word));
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

function targetNeighborhood(surfaces: GridCell[], row: number, col: number, radius: number) {
  return surfaces.filter((cell) => Math.hypot(cell.row - row, cell.col - col) <= radius).map(({ row: cellRow, col: cellCol }) => ({ row: cellRow, col: cellCol }));
}

export function resolveIntentTarget(context: DecisionContext, requirement: string): IntentTargetResolution {
  const surfaces = context.grid.surfaces.filter((cell) => cell.analysisEnabled).sort((a, b) => a.row - b.row || a.col - b.col).map(({ row, col }) => ({ row, col }));
  const rows = [...new Set(surfaces.map((cell) => cell.row))].sort((a, b) => a - b);
  const cols = [...new Set(surfaces.map((cell) => cell.col))].sort((a, b) => a - b);
  const centralRows = new Set(rows.slice(Math.floor(rows.length / 3), Math.ceil((rows.length * 2) / 3)));
  const centralCols = new Set(cols.slice(Math.floor(cols.length / 3), Math.ceil((cols.length * 2) / 3)));
  let targetType: IntentTargetAggregate["targetType"] | undefined;
  let label = "";
  let cells: GridCell[] = [];

  if (includesAny(requirement, ["\u4e2d\u592e\u533a\u57df", "\u4e2d\u5fc3\u533a\u57df", "\u4e2d\u592e"])) {
    targetType = "central";
    label = "\u4e2d\u592e\u533a\u57df";
    cells = surfaces.filter((cell) => centralRows.has(cell.row) && centralCols.has(cell.col));
  } else {
    const direction = requirement.match(/[\u5317\u5357\u4e1c\u897f]\u4fa7/)?.[0] as "北侧" | "南侧" | "东侧" | "西侧" | undefined;
    if (direction) {
      targetType = "direction";
      label = direction;
      cells = directionCells(surfaces, direction, context.grid.northAngleDeg);
    } else if (requirement.includes("\u5165\u53e3\u9644\u8fd1")) {
      return { cells: [], clarification: "\u5f53\u524d\u9879\u76ee\u6ca1\u6709\u53ef\u4fe1\u7684\u5165\u53e3\u6570\u636e\uff0c\u8bf7\u6307\u5b9a\u5165\u53e3\u7f51\u683c\u6216\u9009\u62e9\u5176\u4ed6\u7a7a\u95f4\u8303\u56f4\u3002" };
    } else {
      const requestedCode = requirement.match(/\b[A-Z]+[1-9][0-9]*\b/)?.[0];
      const placement = requestedCode ? context.placements.find((item) => item.displayCode === requestedCode) : context.selectedPlacementId ? context.placements.find((item) => item.id === context.selectedPlacementId) : undefined;
      if (requestedCode) {
        const matching = context.placements.filter((item) => item.displayCode === requestedCode);
        if (matching.length > 1) return { cells: [], clarification: `${requestedCode} \u5bf9\u5e94\u591a\u4e2a\u7a7a\u95f4\u5355\u5143\uff0c\u8bf7\u8fdb\u4e00\u6b65\u6307\u5b9a\u3002` };
        if (placement) {
          targetType = "space-unit";
          label = `${requestedCode} \u5468\u8fb9`;
          const radius = Math.max(1, Math.ceil(10 / context.grid.cellSizeM));
          cells = targetNeighborhood(surfaces, placement.row, placement.col, radius);
        } else {
          return { cells: [], clarification: `\u672a\u627e\u5230\u6b63\u5f0f\u663e\u793a\u4ee3\u53f7 ${requestedCode}\uff0c\u8bf7\u4ece\u5f53\u524d\u5e03\u5c40\u4e2d\u9009\u62e9\u5355\u5143\u6216\u660e\u786e\u7a7a\u95f4\u8303\u56f4\u3002` };
        }
      } else if (includesAny(requirement, ["\u9644\u8fd1", "\u5468\u8fb9"]) && placement) {
        targetType = "selected-placement";
        label = "\u5f53\u524d\u9009\u4e2d\u5bf9\u8c61\u5468\u8fb9";
        const radius = Math.max(1, Math.ceil(10 / context.grid.cellSizeM));
        cells = targetNeighborhood(surfaces, placement.row, placement.col, radius);
      }
    }
  }

  if (!targetType || cells.length === 0) return { cells };
  const keys = new Set(cells.map((cell) => cellKey(cell.row, cell.col)));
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
    cells,
    aggregate: {
      targetType,
      label,
      cells,
      layers,
      global,
      evidence: [{ kind: "computed", label: "\u76ee\u6807\u533a\u57df\u5206\u6790\u7f51\u683c", value: cells.length, unit: "cells" }]
    }
  };
}
