import type { PlacedSpaceUnit, Project } from "@/domain/types";

export function populatedDecisionLayoutFixture(project: Project): PlacedSpaceUnit[] {
  const buildings = project.spaceUnits.filter((unit) => unit.category === "building");
  const landscapes = project.spaceUnits.filter((unit) => unit.category === "landscape");
  const units = [...buildings.slice(0, 3), ...landscapes.slice(0, 3)];
  const cells = (project.grid.allowedCells.length > 0
    ? project.grid.allowedCells
    : Array.from({ length: project.grid.rows * project.grid.cols }, (_, index) => ({ row: Math.floor(index / project.grid.cols), col: index % project.grid.cols })))
    .filter((cell) => cell.row % 3 === 0 && cell.col % 3 === 0).slice(0, 12);
  return cells.flatMap((cell, index) => {
    const unit = units[index % units.length];
    if (!unit) return [];
    return [{ id: `p2-4-populated-${index + 1}`, spaceUnitId: unit.id, row: cell.row, col: cell.col, rotationDeg: unit.rotatable && index % 2 === 1 ? 90 : 0, locked: index === 0, instanceNumber: index + 1 }];
  });
}
