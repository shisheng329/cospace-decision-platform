import { describe, expect, it } from "vitest";
import { getPlacedCells, getRotatedFootprint, validatePlacement } from "../engines/geometry-engine";
import { JsonProjectRepository } from "../repositories";

async function getFixture() {
  const project = await new JsonProjectRepository().getProjectOrThrow("dtwin-student-community");
  const unit = project.spaceUnits.find((candidate) => candidate.id === "space-learning-hub");
  const wideUnit = project.spaceUnits.find((candidate) => candidate.id === "space-service-bar");
  if (!unit || !wideUnit) {
    throw new Error("Missing geometry test fixture units");
  }
  return { project, unit, wideUnit };
}

describe("geometry-engine", () => {
  it("allows a valid placement", async () => {
    const { project, unit } = await getFixture();

    expect(validatePlacement(project, [], unit, { id: "draft", row: 1, col: 1, rotationDeg: 0 })).toBe("valid");
  });

  it("rejects out-of-boundary placement", async () => {
    const { project, unit } = await getFixture();

    expect(validatePlacement(project, [], unit, { id: "draft", row: 12, col: 17, rotationDeg: 0 })).toBe("out_of_boundary");
  });

  it("rejects blocked cells", async () => {
    const { project, unit } = await getFixture();

    expect(validatePlacement(project, [], unit, { id: "draft", row: 0, col: 0, rotationDeg: 0 })).toBe("blocked");
  });

  it("rejects collisions with placed units", async () => {
    const { project, unit } = await getFixture();
    const placed = { id: "placed-1", spaceUnitId: unit.id, row: 1, col: 1, rotationDeg: 0 };

    expect(validatePlacement(project, [placed], unit, { id: "draft", row: 2, col: 2, rotationDeg: 0 })).toBe("collision");
  });

  it("rotates the footprint and occupied cells", async () => {
    const { wideUnit } = await getFixture();

    expect(getRotatedFootprint(wideUnit, 90)).toEqual({ w: 1, h: 3 });
    expect(getPlacedCells(wideUnit, { row: 3, col: 4, rotationDeg: 90 })).toEqual([
      { row: 3, col: 4 },
      { row: 4, col: 4 },
      { row: 5, col: 4 }
    ]);
  });

  it("rejects placements over the project max unit limit", async () => {
    const { project, unit } = await getFixture();
    const placedUnits = Array.from({ length: project.projectLimits.maxPlacedUnits }, (_, index) => ({
      id: `existing-${index}`,
      spaceUnitId: "missing-unit",
      row: 0,
      col: 0,
      rotationDeg: 0
    }));

    expect(validatePlacement(project, placedUnits, unit, { id: "draft", row: 1, col: 1, rotationDeg: 0 })).toBe("invalid_by_rule");
  });
});
