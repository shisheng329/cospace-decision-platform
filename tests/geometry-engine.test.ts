import { describe, expect, it } from "vitest";
import { getPlacedCells, getRotatedFootprintCells, validatePlacement } from "../engines/geometry-engine";
import { JsonProjectRepository } from "../repositories";

async function getFixture() {
  const project = await new JsonProjectRepository().getProjectOrThrow("dtwin-student-community");
  const verticalUnit = project.spaceUnits.find((candidate) => candidate.id === "arch-study-knowledge");
  const lUnit = project.spaceUnits.find((candidate) => candidate.id === "arch-social-event");
  const singleCellUnit = project.spaceUnits.find((candidate) => candidate.id === "land-study-knowledge");
  if (!verticalUnit || !lUnit || !singleCellUnit) {
    throw new Error("Missing real-data geometry test fixture units");
  }
  return { project, verticalUnit, lUnit, singleCellUnit };
}

describe("geometry-engine", () => {
  it("allows a valid placement", async () => {
    const { project, verticalUnit } = await getFixture();

    expect(validatePlacement(project, [], verticalUnit, { id: "draft", row: 0, col: 0, rotationDeg: 0 })).toBe("valid");
  });

  it("rejects out-of-boundary placement", async () => {
    const { project, verticalUnit } = await getFixture();

    expect(validatePlacement(project, [], verticalUnit, { id: "draft", row: 12, col: 17, rotationDeg: 0 })).toBe("out_of_boundary");
  });

  it("rejects blocked cells", async () => {
    const { project, singleCellUnit } = await getFixture();

    expect(validatePlacement(project, [], singleCellUnit, { id: "draft", row: 0, col: 4, rotationDeg: 0 })).toBe("blocked");
  });

  it("rejects collisions with actual occupied cells", async () => {
    const { project, lUnit } = await getFixture();
    const placed = { id: "placed-1", spaceUnitId: lUnit.id, row: 4, col: 0, rotationDeg: 0 };

    expect(validatePlacement(project, [placed], lUnit, { id: "draft", row: 4, col: 0, rotationDeg: 0 })).toBe("collision");
  });

  it("allows placement in the empty cell of an L-shaped footprint", async () => {
    const { project, lUnit, singleCellUnit } = await getFixture();
    const placed = { id: "placed-l", spaceUnitId: lUnit.id, row: 4, col: 0, rotationDeg: 0 };

    expect(validatePlacement(project, [placed], singleCellUnit, { id: "draft", row: 5, col: 0, rotationDeg: 0 })).toBe("valid");
  });

  it("rotates L-shaped occupied cells in 90-degree steps", async () => {
    const { lUnit } = await getFixture();

    expect(getRotatedFootprintCells(lUnit, 0)).toEqual([
      { row: 0, col: 0 },
      { row: 0, col: 1 },
      { row: 1, col: 1 }
    ]);
    expect(getRotatedFootprintCells(lUnit, 90)).toEqual([
      { row: 0, col: 1 },
      { row: 1, col: 0 },
      { row: 1, col: 1 }
    ]);
    expect(getPlacedCells(lUnit, { row: 4, col: 6, rotationDeg: 180 })).toEqual([
      { row: 4, col: 6 },
      { row: 5, col: 6 },
      { row: 5, col: 7 }
    ]);
  });

  it("allows a deleted unit position to be reused", async () => {
    const { project, singleCellUnit } = await getFixture();
    const placed = { id: "placed-1", spaceUnitId: singleCellUnit.id, row: 4, col: 0, rotationDeg: 0 };

    expect(validatePlacement(project, [placed], singleCellUnit, { id: "draft", row: 4, col: 0, rotationDeg: 0 })).toBe("collision");
    expect(validatePlacement(project, [], singleCellUnit, { id: "draft", row: 4, col: 0, rotationDeg: 0 })).toBe("valid");
  });

  it("rejects placements over the project max unit limit", async () => {
    const { project, singleCellUnit } = await getFixture();
    const placedUnits = Array.from({ length: project.projectLimits.maxPlacedUnits }, (_, index) => ({
      id: `existing-${index}`,
      spaceUnitId: "missing-unit",
      row: 0,
      col: 0,
      rotationDeg: 0
    }));

    expect(validatePlacement(project, placedUnits, singleCellUnit, { id: "draft", row: 4, col: 0, rotationDeg: 0 })).toBe("invalid_by_rule");
  });
});