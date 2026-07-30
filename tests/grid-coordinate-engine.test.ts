import { describe, expect, it } from "vitest";
import { getRectangularGridLineSegments, gridCellCenterToWorld, gridPlacementCenterToWorld, worldToGridCell } from "@/engines/grid-coordinate-engine";

describe("grid-coordinate-engine", () => {
  it("maps grid cells to stable world centers", () => {
    expect(gridCellCenterToWorld({ row: 2, col: 3 })).toEqual({ x: 3.5, z: 2.5 });
    expect(gridCellCenterToWorld({ row: 2, col: 3 }, 12)).toEqual({ x: 42, z: 30 });
    expect(worldToGridCell({ x: 3.9, z: 2.1 })).toEqual({ row: 2, col: 3 });
    expect(worldToGridCell({ x: 47, z: 31 }, 12)).toEqual({ row: 2, col: 3 });
  });

  it("maps placement footprints to the same center in 0 and 180 degree rotations", () => {
    const footprint = { w: 2, h: 1 };
    expect(gridPlacementCenterToWorld({ row: 4, col: 5, footprint, rotationDeg: 0 })).toEqual({ x: 6, z: 4.5 });
    expect(gridPlacementCenterToWorld({ row: 4, col: 5, footprint, rotationDeg: 180 })).toEqual({ x: 6, z: 4.5 });
    expect(gridPlacementCenterToWorld({ row: 4, col: 5, footprint, rotationDeg: 0, cellSizeM: 12 })).toEqual({ x: 72, z: 54 });
  });

  it("uses irregular footprint cells for the placement center", () => {
    expect(gridPlacementCenterToWorld({
      row: 1,
      col: 2,
      footprint: { w: 2, h: 2 },
      footprintCells: [{ row: 0, col: 0 }, { row: 1, col: 1 }],
      rotationDeg: 0
    })).toEqual({ x: 3, z: 2 });
  });

  it("generates exact rectangular site grid boundaries without half-cell offsets", () => {
    const segments = getRectangularGridLineSegments({ rows: 13, cols: 18, cellSizeM: 12 });
    const vertical = segments.slice(0, 19);
    const horizontal = segments.slice(19);

    expect(segments).toHaveLength(33);
    expect(vertical[0]).toEqual({ start: { x: 0, z: 0 }, end: { x: 0, z: 156 } });
    expect(vertical[1].start.x).toBe(12);
    expect(vertical.at(-1)).toEqual({ start: { x: 216, z: 0 }, end: { x: 216, z: 156 } });
    expect(horizontal[0]).toEqual({ start: { x: 0, z: 0 }, end: { x: 216, z: 0 } });
    expect(horizontal[1].start.z).toBe(12);
    expect(horizontal.at(-1)).toEqual({ start: { x: 0, z: 156 }, end: { x: 216, z: 156 } });
    expect(horizontal.some((segment) => segment.start.z === 6)).toBe(false);
  });
});
