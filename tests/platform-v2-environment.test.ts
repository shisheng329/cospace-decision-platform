import { describe, expect, it } from "vitest";
import { evaluateEnvironment, resolveOutdoorAnalysisCells } from "@/engines/environment-engine";
import { buildEvaluationContext } from "@/engines/evaluation-context";
import { evaluateLayoutBundle, ScoringParameterResolver } from "@/engines/scoring-engine/platform-v2";
import { JsonProjectRepository } from "@/repositories";

const repository = new JsonProjectRepository();

async function environmentFixture() {
  const project = await repository.getProjectOrThrow("dtwin-student-community");
  const layout = { placedUnits: [
    { id: "building", spaceUnitId: "arch-study-knowledge", row: 4, col: 4, rotationDeg: 0 },
    { id: "landscape", spaceUnitId: "land-social-event", row: 7, col: 7, rotationDeg: 0 }
  ] };
  const context = buildEvaluationContext(project, layout);
  const parameters = new ScoringParameterResolver(project.scoringTargets);
  return { project, context, parameters };
}

describe("platform_v2 environmental evaluation", () => {
  it("uses only configured public, path, and landscape cells", async () => {
    const { context } = await environmentFixture();
    const cells = resolveOutdoorAnalysisCells(context);
    expect(cells.length).toBeGreaterThan(0);
    expect(cells.length).toBeLessThan(context.cells.allowed.length);
  });

  it("produces four layers from the same deterministic evaluation", async () => {
    const { context, parameters } = await environmentFixture();
    const first = evaluateEnvironment(context, parameters);
    const second = evaluateEnvironment(context, parameters);
    expect(first.layers.map((layer) => layer.layerId)).toEqual(["green-ratio", "sunlight", "wind", "visibility"]);
    expect(first.layers).toEqual(second.layers);
    expect(first.indicators).toEqual(second.indicators);
    for (const layer of first.layers) for (const cell of layer.cells) expect(Number.isFinite(cell.value)).toBe(true);
  });

  it("marks sunlight and wind as simplified estimates", async () => {
    const { context, parameters } = await environmentFixture();
    const result = evaluateEnvironment(context, parameters);
    expect(result.indicators.sunlight_v2.status).toBe("estimated");
    expect(result.indicators.wind_v2.status).toBe("estimated");
    expect(result.indicators.visual_permeability_v2.status).toBe("complete");
    expect(result.indicators.sunlight_v2.warnings.join(" ")).toContain("Ladybug");
    expect(result.indicators.wind_v2.warnings.join(" ")).toContain("CFD");
  });

  it("returns one bundle so scoring and layers share a run", async () => {
    const { project, context } = await environmentFixture();
    const bundle = evaluateLayoutBundle(context, project.scoringRuleSet, project.scoringTargets, "environment-test");
    expect(bundle.environmentLayers).toHaveLength(4);
    const environmentIndicators = bundle.evaluationResult.dimensions.flatMap((dimension) => dimension.indicators).filter((indicator) => ["sunlight", "wind", "visual-permeability"].includes(indicator.indicatorId));
    expect(environmentIndicators.map((indicator) => indicator.status)).toEqual(["estimated", "estimated", "complete"]);
    expect(environmentIndicators.every((indicator) => indicator.score !== null)).toBe(true);
  });
});