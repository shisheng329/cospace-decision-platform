import { describe, expect, it } from "vitest";
import { getPlacedGridCells, getRectFootprintCells, offsetPlacement, rotatePlacementAroundCenter, validateGridEditPlacement } from "@/engines/grid-edit-engine";

type TestPlacement = {
  id: string;
  unitId: string;
  row: number;
  col: number;
  rotationDeg: number;
};

const unit = { footprint: { w: 2, h: 1 }, cells: getRectFootprintCells({ w: 2, h: 1 }) };

function cellsFor(placement: TestPlacement) {
  return getPlacedGridCells(unit.cells, unit.footprint, placement);
}

describe("grid-edit-engine", () => {
  it("rotates around the placement center", () => {
    const placed: TestPlacement = { id: "a", unitId: "u", row: 2, col: 2, rotationDeg: 0 };
    const rotated = rotatePlacementAroundCenter(unit.cells, unit.footprint, placed);
    expect(rotated.rotationDeg).toBe(90);
    expect(cellsFor(rotated)).toEqual([{ row: 2, col: 3 }, { row: 3, col: 3 }]);
  });

  it("validates boundary and collision with footprint cells", () => {
    const placed: TestPlacement = { id: "a", unitId: "u", row: 0, col: 0, rotationDeg: 0 };
    const collision: TestPlacement = { id: "b", unitId: "u", row: 0, col: 1, rotationDeg: 0 };
    const outside: TestPlacement = { id: "c", unitId: "u", row: 0, col: 3, rotationDeg: 0 };

    expect(validateGridEditPlacement({ rows: 3, cols: 4, placements: [placed], draft: collision, getCells: cellsFor })).toBe("collision");
    expect(validateGridEditPlacement({ rows: 3, cols: 4, placements: [placed], draft: outside, getCells: cellsFor })).toBe("out_of_boundary");
  });

  it("creates offset copies without losing custom fields", () => {
    const placed: TestPlacement = { id: "a", unitId: "u", row: 1, col: 1, rotationDeg: 270 };
    expect(offsetPlacement(placed, "copy", 2)).toEqual({ id: "copy", unitId: "u", row: 3, col: 3, rotationDeg: 270 });
  });
});
