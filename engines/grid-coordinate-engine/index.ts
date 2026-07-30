import type { GridCellRef } from "@/domain/types";
import { getRotatedLocalCells } from "@/engines/grid-edit-engine";

export type WorldPoint = {
  x: number;
  z: number;
};

export type GridLineSegment = {
  start: WorldPoint;
  end: WorldPoint;
};

export function getRectangularGridLineSegments(options: {
  rows: number;
  cols: number;
  cellSizeM?: number;
}): GridLineSegment[] {
  const cellSizeM = options.cellSizeM ?? 1;
  const width = options.cols * cellSizeM;
  const depth = options.rows * cellSizeM;
  const segments: GridLineSegment[] = [];

  for (let col = 0; col <= options.cols; col += 1) {
    const x = col * cellSizeM;
    segments.push({ start: { x, z: 0 }, end: { x, z: depth } });
  }
  for (let row = 0; row <= options.rows; row += 1) {
    const z = row * cellSizeM;
    segments.push({ start: { x: 0, z }, end: { x: width, z } });
  }

  return segments;
}

export function gridCellCenterToWorld(cell: GridCellRef, cellSizeM = 1): WorldPoint {
  return { x: (cell.col + 0.5) * cellSizeM, z: (cell.row + 0.5) * cellSizeM };
}

export function gridPlacementCenterToWorld(options: {
  row: number;
  col: number;
  footprint: { w: number; h: number };
  footprintCells?: GridCellRef[];
  rotationDeg: number;
  cellSizeM?: number;
}): WorldPoint {
  const cellSizeM = options.cellSizeM ?? 1;
  const cells = options.footprintCells?.length
    ? getRotatedLocalCells(options.footprintCells, options.footprint, options.rotationDeg)
    : getRotatedLocalCells(
        Array.from({ length: options.footprint.w * options.footprint.h }, (_, index) => ({
          row: Math.floor(index / options.footprint.w),
          col: index % options.footprint.w
        })),
        options.footprint,
        options.rotationDeg
      );
  const minRow = Math.min(...cells.map((cell) => cell.row));
  const maxRow = Math.max(...cells.map((cell) => cell.row));
  const minCol = Math.min(...cells.map((cell) => cell.col));
  const maxCol = Math.max(...cells.map((cell) => cell.col));
  return {
    x: (options.col + (minCol + maxCol + 1) / 2) * cellSizeM,
    z: (options.row + (minRow + maxRow + 1) / 2) * cellSizeM
  };
}

export function worldToGridCell(point: WorldPoint, cellSizeM = 1): GridCellRef {
  return { row: Math.floor(point.z / cellSizeM), col: Math.floor(point.x / cellSizeM) };
}
