import type { GridCellRef } from "@/domain/types";

export type GridEditPlacement = {
  id: string;
  row: number;
  col: number;
  rotationDeg: number;
};

export type GridEditStatus = "valid" | "out_of_boundary" | "collision";

export function normalizeRotationDeg(rotationDeg: number): 0 | 90 | 180 | 270 {
  const normalized = ((rotationDeg % 360) + 360) % 360;
  if (normalized === 90 || normalized === 180 || normalized === 270) {
    return normalized;
  }
  return 0;
}

export function getRectFootprintCells(footprint: { w: number; h: number }): GridCellRef[] {
  return Array.from({ length: footprint.w * footprint.h }, (_, index) => ({
    row: Math.floor(index / footprint.w),
    col: index % footprint.w
  }));
}

export function getRotatedLocalCells(cells: GridCellRef[], footprint: { w: number; h: number }, rotationDeg: number): GridCellRef[] {
  const rotation = normalizeRotationDeg(rotationDeg);
  const { w, h } = footprint;
  return cells
    .map((cell) => {
      if (rotation === 90) return { row: cell.col, col: h - 1 - cell.row };
      if (rotation === 180) return { row: h - 1 - cell.row, col: w - 1 - cell.col };
      if (rotation === 270) return { row: w - 1 - cell.col, col: cell.row };
      return { ...cell };
    })
    .sort((a, b) => a.row - b.row || a.col - b.col);
}

export function getPlacedGridCells(cells: GridCellRef[], footprint: { w: number; h: number }, placement: Pick<GridEditPlacement, "row" | "col" | "rotationDeg">): GridCellRef[] {
  return getRotatedLocalCells(cells, footprint, placement.rotationDeg).map((cell) => ({
    row: placement.row + cell.row,
    col: placement.col + cell.col
  }));
}

function getBounds(cells: GridCellRef[]) {
  const rows = cells.map((cell) => cell.row);
  const cols = cells.map((cell) => cell.col);
  return {
    minRow: Math.min(...rows),
    maxRow: Math.max(...rows),
    minCol: Math.min(...cols),
    maxCol: Math.max(...cols)
  };
}

export function rotatePlacementAroundCenter<T extends GridEditPlacement>(cells: GridCellRef[], footprint: { w: number; h: number }, placement: T, nextRotationDeg = placement.rotationDeg + 90): T {
  const currentCells = getPlacedGridCells(cells, footprint, placement);
  const currentBounds = getBounds(currentCells);
  const centerRow = (currentBounds.minRow + currentBounds.maxRow) / 2;
  const centerCol = (currentBounds.minCol + currentBounds.maxCol) / 2;
  const nextLocalCells = getRotatedLocalCells(cells, footprint, nextRotationDeg);
  const nextBounds = getBounds(nextLocalCells);
  const nextHeight = nextBounds.maxRow - nextBounds.minRow;
  const nextWidth = nextBounds.maxCol - nextBounds.minCol;

  return {
    ...placement,
    row: Math.round(centerRow - nextHeight / 2 - nextBounds.minRow),
    col: Math.round(centerCol - nextWidth / 2 - nextBounds.minCol),
    rotationDeg: normalizeRotationDeg(nextRotationDeg)
  };
}

export function offsetPlacement<T extends GridEditPlacement>(placement: T, id: string, offset = 1): T {
  return { ...placement, id, row: placement.row + offset, col: placement.col + offset };
}

export function validateGridEditPlacement<T extends GridEditPlacement>(options: {
  rows: number;
  cols: number;
  placements: T[];
  draft: T;
  getCells: (placement: T) => GridCellRef[];
}): GridEditStatus {
  const draftCells = options.getCells(options.draft);
  if (draftCells.some((cell) => cell.row < 0 || cell.col < 0 || cell.row >= options.rows || cell.col >= options.cols)) {
    return "out_of_boundary";
  }

  const occupied = new Set<string>();
  options.placements.filter((placement) => placement.id !== options.draft.id).forEach((placement) => {
    options.getCells(placement).forEach((cell) => occupied.add(`${cell.row}:${cell.col}`));
  });

  return draftCells.some((cell) => occupied.has(`${cell.row}:${cell.col}`)) ? "collision" : "valid";
}

export function isEditableShortcutTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return Boolean(target.closest("input, textarea, select, [contenteditable='true'], [role='dialog']"));
}
