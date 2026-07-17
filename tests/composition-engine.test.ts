import { describe, expect, it } from "vitest";
import { combineRotationDeg, resolveSpaceUnitComposition, rotateLocalXZ } from "@/engines/composition-engine";
import { JsonProjectRepository } from "@/repositories";

describe("composition-engine", () => {
  it("resolves SpaceUnit composition into BaseUnit model instances", async () => {
    const project = await new JsonProjectRepository().getProjectOrThrow("dtwin-student-community");
    const unit = project.spaceUnits.find((item) => item.id === "arch-life-leisure");
    expect(unit).toBeDefined();
    const resolved = resolveSpaceUnitComposition(project, unit!);
    expect(resolved).toHaveLength(4);
    expect(resolved.every((item) => item.modelAssetPath.startsWith("/assets/dtwin/base-units/models/"))).toBe(true);
    expect(resolved.every((item) => item.scale === 1)).toBe(true);
    expect(resolved.map((item) => item.localPosition.x)).toEqual([18, 6, -6, -18]);
    expect(resolved.every((item) => item.localPosition.y === 0)).toBe(true);
  });

  it("rotates local X/Z clockwise for top-view positive rotation", () => {
    expect(rotateLocalXZ({ x: 0, z: 12 }, 90).x).toBeCloseTo(12, 8);
    expect(rotateLocalXZ({ x: 0, z: 12 }, 90).z).toBeCloseTo(0, 8);
    expect(rotateLocalXZ({ x: 12, z: 0 }, 90).x).toBeCloseTo(0, 8);
    expect(rotateLocalXZ({ x: 12, z: 0 }, 90).z).toBeCloseTo(-12, 8);
    expect(combineRotationDeg(270, 90)).toBe(0);
  });
});
