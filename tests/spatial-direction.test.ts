import { describe, expect, it } from "vitest";
import {
  buildSpatialDirectionReference,
  resolveExplicitSpatialAnchor,
  viewportDirectionToCardinal
} from "@/engines/decision-engine/spatial-direction";
import { resolveIntentTarget } from "@/engines/decision-engine/intent-target";
import { decisionContextFixture } from "./fixtures/decision-context";

describe("SpatialDirectionReference", () => {
  it.each([
    [0, "southwest"],
    [90, "southeast"],
    [180, "northeast"],
    [270, "northwest"]
  ] as const)("maps viewport bottom-left with clockwise northAngleDeg=%s", (northAngleDeg, expected) => {
    expect(viewportDirectionToCardinal("bottom-left", northAngleDeg)).toBe(expected);
  });

  it("keeps viewport-relative and cardinal language distinct", () => {
    expect(resolveExplicitSpatialAnchor("帮我优化左下角的绿化率", 0)).toMatchObject({
      source: "viewport-relative",
      viewportDirection: "bottom-left",
      cardinalDirection: "southwest",
      regionId: "southwest"
    });
    expect(resolveExplicitSpatialAnchor("帮我优化西南区域的绿化率", 90)).toMatchObject({
      source: "cardinal",
      cardinalDirection: "southwest",
      regionId: "southwest"
    });
  });

  it("normalizes the site north reference", () => {
    expect(buildSpatialDirectionReference(450)).toEqual({ northAngleDeg: 90, viewportTopCardinal: "west" });
  });

  it("keeps RegionReferenceCells stable when metric eligibility changes", () => {
    const context = decisionContextFixture();
    const changedEligibility = decisionContextFixture({
      grid: {
        ...context.grid,
        surfaces: context.grid.surfaces.map((cell) => ({ ...cell, analysisEnabled: cell.col % 2 === 0 }))
      }
    });
    expect(resolveIntentTarget(context, "左下角").region?.cells)
      .toEqual(resolveIntentTarget(changedEligibility, "左下角").region?.cells);
  });
});
