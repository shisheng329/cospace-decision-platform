import type { GridCellRef, GridConfig, PlacedSpaceUnit, PlacementStatus, Project, SpaceUnit } from "@/domain/types";

const cellKey = (cell: GridCellRef) => `${cell.row}:${cell.col}`;

export function getRotatedFootprint(unit: SpaceUnit, rotationDeg: number): { w: number; h: number } {
  const normalized = ((rotationDeg % 360) + 360) % 360;
  if (normalized === 90 || normalized === 270) {
    return { w: unit.footprint.h, h: unit.footprint.w };
  }
  return unit.footprint;
}

export function getPlacedCells(unit: SpaceUnit, placement: Pick<PlacedSpaceUnit, "row" | "col" | "rotationDeg">): GridCellRef[] {
  const footprint = getRotatedFootprint(unit, placement.rotationDeg);
  const cells: GridCellRef[] = [];
  for (let y = 0; y < footprint.h; y += 1) {
    for (let x = 0; x < footprint.w; x += 1) {
      cells.push({ row: placement.row + y, col: placement.col + x });
    }
  }
  return cells;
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
  if (placedUnits.length >= project.projectLimits.maxPlacedUnits) {
    return "invalid_by_rule";
  }
  return "valid";
}
