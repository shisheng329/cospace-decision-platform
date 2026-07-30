import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import baseUnits from "@/data/templates/dtwin-student-community/base-units.json";
import grid from "@/data/templates/dtwin-student-community/grid.json";
import manifest from "@/data/templates/dtwin-student-community/import-manifest.json";
import scoringRules from "@/data/templates/dtwin-student-community/scoring-rules.json";
import scoringTargets from "@/data/templates/dtwin-student-community/scoring-targets.json";
import simulationRules from "@/data/templates/dtwin-student-community/simulation-rules.json";
import spaceUnits from "@/data/templates/dtwin-student-community/space-units.json";

const ROOT = process.cwd();
const SOURCE = path.join(ROOT, "data", "source", "dtwin", manifest.sourceFile);
const sha256 = (filePath: string) => crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

describe("platform_v2 generated configuration", () => {
  it("tracks the authoritative workbook by hash", () => {
    expect(fs.existsSync(SOURCE)).toBe(true);
    expect(sha256(SOURCE)).toBe(manifest.sourceSha256);
    expect(manifest.sourceSha256).toBe("92c29aa5d4a4eda421e5c4b436ab514168252c3cd0ca230965c6a159fea9ebc3");
    expect(manifest.formulaVersion).toBe("platform_v2");
  });

  it("contains the confirmed five dimensions, twelve formulas, and 67 parameters", () => {
    const indicators = scoringRules.dimensions.flatMap((dimension) => dimension.indicators);
    expect(scoringRules.dimensions).toHaveLength(5);
    expect(indicators).toHaveLength(12);
    expect(new Set(indicators.map((indicator) => indicator.id)).size).toBe(12);
    expect(new Set(indicators.map((indicator) => indicator.formulaId)).size).toBe(12);
    expect(indicators.every((indicator) => indicator.formulaVersion === "platform_v2")).toBe(true);
    expect(scoringTargets.parameters).toHaveLength(67);
    expect(new Set(scoringTargets.parameters.map((parameter) => parameter.id)).size).toBe(67);
  });

  it("keeps imported references and normalized weights valid", () => {
    const baseIds = new Set(baseUnits.map((unit) => unit.id));
    const targetIds = new Set(scoringTargets.parameters.map((parameter) => parameter.id));
    for (const unit of spaceUnits) {
      for (const component of unit.composition) expect(baseIds.has(component.baseUnitId)).toBe(true);
    }
    for (const indicator of scoringRules.dimensions.flatMap((dimension) => dimension.indicators)) {
      for (const targetId of indicator.targetRefs) expect(targetIds.has(targetId)).toBe(true);
    }
    for (const dimension of scoringRules.dimensions) {
      expect(sum(dimension.indicators.map((indicator) => indicator.weight))).toBeCloseTo(1, 2);
    }
  });

  it("keeps runtime data web-safe and enables only four computed layers", () => {
    const runtime = JSON.stringify({ baseUnits, grid, scoringRules, scoringTargets, simulationRules, spaceUnits });
    expect(runtime).not.toMatch(/[A-Z]:\\/i);
    expect(grid.blockedCells).toHaveLength(66);
    expect(baseUnits).toHaveLength(11);
    expect(spaceUnits).toHaveLength(11);
    expect(simulationRules.layers.map((layer) => layer.id)).toEqual(["green-ratio", "sunlight", "wind", "visibility"]);
    expect(baseUnits.filter((unit) => unit.category === "landscape").every((unit) => unit.evaluation.modelMinYExpectedM === -0.35)).toBe(true);
  });
});