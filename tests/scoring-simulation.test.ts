import { describe, expect, it } from "vitest";
import { buildEvaluationContext } from "../engines/evaluation-context";
import { evaluateLayoutBundle } from "../engines/scoring-engine";
import { JsonProjectRepository } from "../repositories";

async function getProject() {
  return new JsonProjectRepository().getProjectOrThrow("dtwin-student-community");
}

describe("platform_v2 scoring and evaluation layers", () => {
  it("marks an empty layout incomplete instead of inventing a mock score", async () => {
    const project = await getProject();
    const context = buildEvaluationContext(project, { placedUnits: [] });
    const bundle = evaluateLayoutBundle(context, project.scoringRuleSet, project.scoringTargets, "empty");

    expect(bundle.evaluationResult.overallScore).toBeNull();
    expect(bundle.evaluationResult.formulaVersion).toBe("platform_v2");
    expect(bundle.evaluationResult.dimensions).toHaveLength(5);
    expect(bundle.evaluationResult.dimensions.flatMap((dimension) => dimension.indicators)).toHaveLength(12);
    expect(bundle.environmentLayers).toHaveLength(3);
  });

  it("returns deterministic results for the same placed layout", async () => {
    const project = await getProject();
    const layout = {
      placedUnits: [
        { id: "placed-building", spaceUnitId: "arch-study-knowledge", row: 4, col: 4, rotationDeg: 0 },
        { id: "placed-landscape", spaceUnitId: "land-social-event", row: 8, col: 8, rotationDeg: 0 }
      ]
    };
    const first = evaluateLayoutBundle(buildEvaluationContext(project, layout), project.scoringRuleSet, project.scoringTargets, "same");
    const second = evaluateLayoutBundle(buildEvaluationContext(project, layout), project.scoringRuleSet, project.scoringTargets, "same");

    expect({ ...first.evaluationResult, generatedAt: "fixed" }).toEqual({ ...second.evaluationResult, generatedAt: "fixed" });
    expect(first.environmentLayers).toEqual(second.environmentLayers);
  });

  it("matches the five research dimensions and twelve workbook indicators", async () => {
    const project = await getProject();
    const dimensions = project.scoringRuleSet.dimensions;

    expect(project.scoringRuleSet.version).toBe("2.0.0-platform-v2");
    expect(dimensions.map((dimension) => dimension.id)).toEqual([
      "functional-rationality",
      "spatial-efficiency",
      "social-interaction",
      "environment-quality",
      "aesthetic-cultural-fit"
    ]);
    expect(dimensions.map((dimension) => dimension.weight)).toEqual([0.462, 0.258, 0.146, 0.093, 0.041]);
    expect(dimensions.flatMap((dimension) => dimension.indicators)).toHaveLength(12);
    expect(dimensions.reduce((sum, dimension) => sum + dimension.weight, 0)).toBeCloseTo(1, 8);
    dimensions.forEach((dimension) => {
      expect(dimension.indicators.reduce((sum, indicator) => sum + indicator.weight, 0)).toBeCloseTo(1, 2);
      expect(dimension.mock).toBe(false);
    });
  });
});