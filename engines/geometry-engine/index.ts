import type { GridCellRef, GridConfig, PlacedSpaceUnit, PlacementStatus, Project, SpaceUnit } from "@/domain/types";

const cellKey = (cell: GridCellRef) => `${cell.row}:${cell.col}`;

function normalizeRotation(rotationDeg: number): 0 | 90 | 180 | 270 {
  const normalized = ((rotationDeg % 360) + 360) % 360;
  if (normalized === 90 || normalized === 180 || normalized === 270) {
    return normalized;
  }
  return 0;
}

function getBaseFootprintCells(unit: SpaceUnit): GridCellRef[] {
  if (unit.simulationGeometry.footprintCells.length > 0) {
    return unit.simulationGeometry.footprintCells;
  }

  return Array.from({ length: unit.footprint.w * unit.footprint.h }, (_, index) => ({
    row: Math.floor(index / unit.footprint.w),
    col: index % unit.footprint.w
  }));
}

export function getRotatedFootprint(unit: SpaceUnit, rotationDeg: number): { w: number; h: number } {
  const normalized = normalizeRotation(rotationDeg);
  if (normalized === 90 || normalized === 270) {
    return { w: unit.footprint.h, h: unit.footprint.w };
  }
  return unit.footprint;
}

export function getRotatedFootprintCells(unit: SpaceUnit, rotationDeg: number): GridCellRef[] {
  const rotation = normalizeRotation(rotationDeg);
  const { w, h } = unit.footprint;

  return getBaseFootprintCells(unit)
    .map((cell) => {
      if (rotation === 90) {
        return { row: cell.col, col: h - 1 - cell.row };
      }
      if (rotation === 180) {
        return { row: h - 1 - cell.row, col: w - 1 - cell.col };
      }
      if (rotation === 270) {
        return { row: w - 1 - cell.col, col: cell.row };
      }
      return { row: cell.row, col: cell.col };
    })
    .sort((a, b) => a.row - b.row || a.col - b.col);
}

export function getPlacedCells(unit: SpaceUnit, placement: Pick<PlacedSpaceUnit, "row" | "col" | "rotationDeg">): GridCellRef[] {
  return getRotatedFootprintCells(unit, placement.rotationDeg).map((cell) => ({
    row: placement.row + cell.row,
    col: placement.col + cell.col
  }));
}

export function isAllowedCell(grid: GridConfig, cell: GridCellRef): boolean {
  if (cell.row < 0 || cell.col < 0 || cell.row >= grid.rows || cell.col >= grid.cols) {
    return false;
  }
  const blocked = new Set(grid.blockedCells.map(cellKey));
  if (blocked.has(cellKey(cell))) {
    return false;
  }
  if (grid.allowedCells.length === 0) {
    return true;
  }
  return new Set(grid.allowedCells.map(cellKey)).has(cellKey(cell));
}

export function validatePlacement(project: Project, placedUnits: PlacedSpaceUnit[], unit: SpaceUnit, draft: Pick<PlacedSpaceUnit, "row" | "col" | "rotationDeg" | "id">): PlacementStatus {
  const cells = getPlacedCells(unit, draft);
  if (cells.some((cell) => cell.row < 0 || cell.col < 0 || cell.row >= project.grid.rows || cell.col >= project.grid.cols)) {
    return "out_of_boundary";
  }
  if (cells.some((cell) => !isAllowedCell(project.grid, cell))) {
    return "blocked";
  }

  const occupied = new Set<string>();
  for (const placed of placedUnits) {
    if (placed.id === draft.id) {
      continue;
    }
    const placedUnit = project.spaceUnits.find((candidate) => candidate.id === placed.spaceUnitId);
    if (!placedUnit) {
      continue;
    }
    getPlacedCells(placedUnit, placed).forEach((cell) => occupied.add(cellKey(cell)));
  }

  if (cells.some((cell) => occupied.has(cellKey(cell)))) {
    return "collision";
  }
  const addsPlacement = !placedUnits.some((placed) => placed.id === draft.id);
  if (addsPlacement && placedUnits.length >= project.projectLimits.maxPlacedUnits) {
    return "invalid_by_rule";
  }
  return "valid";
}