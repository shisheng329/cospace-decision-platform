import type { GridCellRef } from "@/domain/types";
import { getRotatedLocalCells } from "@/engines/grid-edit-engine";

export type WorldPoint = {
  x: number;
  z: number;
};

export function gridCellCenterToWorld(cell: GridCellRef): WorldPoint {
  return { x: cell.col + 0.5, z: cell.row + 0.5 };
}

export function gridPlacementCenterToWorld(options: {
  row: number;
  col: number;
  footprint: { w: number; h: number };
  footprintCells?: GridCellRef[];
  rotationDeg: number;
}): WorldPoint {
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
    x: options.col + (minCol + maxCol + 1) / 2,
    z: options.row + (minRow + maxRow + 1) / 2
  };
}

export function worldToGridCell(point: WorldPoint): GridCellRef {
  return { row: Math.floor(point.z), col: Math.floor(point.x) };
}
