import { describe, expect, it } from "vitest";
import { ScoringEngine } from "../engines/scoring-engine";
import { SimulationEngine } from "../engines/simulation-engine";
import { JsonProjectRepository } from "../repositories";

async function getProject() {
  return new JsonProjectRepository().getProjectOrThrow("dtwin-student-community");
}

describe("scoring and simulation engines", () => {
  it("scores an empty layout within the 0-100 range", async () => {
    const project = await getProject();
    const simulation = new SimulationEngine().run(project, { placedUnits: [] }, project.simulationRuleSet);
    const score = new ScoringEngine().calculate(project, { placedUnits: [] }, project.scoringRuleSet, simulation);

    expect(score.mock).toBe(true);
    expect(score.overallScore).toBeGreaterThanOrEqual(0);
    expect(score.overallScore).toBeLessThanOrEqual(100);
    expect(score.dimensions).toHaveLength(project.scoringRuleSet.dimensions.length);
  });

  it("changes score when different SpaceUnits are placed", async () => {
    const project = await getProject();
    const engine = new ScoringEngine();
    const simulationEngine = new SimulationEngine();
    const greenLayout = { placedUnits: [{ id: "placed-green", spaceUnitId: "land-social-event", row: 1, col: 1, rotationDeg: 0 }] };
    const towerLayout = { placedUnits: [{ id: "placed-tower", spaceUnitId: "arch-life-leisure", row: 1, col: 1, rotationDeg: 0 }] };

    const greenScore = engine.calculate(project, greenLayout, project.scoringRuleSet, simulationEngine.run(project, greenLayout, project.simulationRuleSet));
    const towerScore = engine.calculate(project, towerLayout, project.scoringRuleSet, simulationEngine.run(project, towerLayout, project.simulationRuleSet));

    expect(greenScore.overallScore).not.toBe(towerScore.overallScore);
    for (const result of [greenScore, towerScore]) {
      expect(result.overallScore).toBeGreaterThanOrEqual(0);
      expect(result.overallScore).toBeLessThanOrEqual(100);
      result.dimensions.forEach((dimension) => {
        expect(dimension.score).toBeGreaterThanOrEqual(0);
        expect(dimension.score).toBeLessThanOrEqual(100);
      });
    }
  });

  it("returns ready mock simulation layers within the 0-100 range", async () => {
    const project = await getProject();
    const layout = { placedUnits: [{ id: "placed-1", spaceUnitId: "arch-study-knowledge", row: 1, col: 1, rotationDeg: 0 }] };
    const result = new SimulationEngine().run(project, layout, project.simulationRuleSet);

    expect(result.mock).toBe(true);
    expect(result.layers).toHaveLength(project.simulationRuleSet.layers.length);
    result.layers.forEach((layer) => {
      expect(layer.status).toBe("ready");
      expect(layer.score).toBeGreaterThanOrEqual(0);
      expect(layer.score).toBeLessThanOrEqual(100);
    });
  });

  it("matches the five research dimensions and twelve workbook indicators", async () => {
    const project = await getProject();
    const dimensions = project.scoringRuleSet.dimensions;

    expect(project.scoringRuleSet.version).toBe("0.2.0-real-indicators-mock-formulas");
    expect(dimensions.map((dimension) => dimension.id)).toEqual([
      "functional-rationality",
      "spatial-efficiency",
      "social-interaction",
      "environment-quality",
      "aesthetic-cultural-fit"
    ]);
    expect(dimensions.map((dimension) => dimension.weight)).toEqual([0.462, 0.258, 0.146, 0.093, 0.041]);
    expect(dimensions.flatMap((dimension) => dimension.indicators.map((indicator) => indicator.id))).toEqual([
      "functional-coverage",
      "service-accessibility",
      "space-utilization",
      "circulation-conflict",
      "public-open-space-ratio",
      "activity-capacity",
      "green-ratio",
      "sunlight",
      "wind",
      "visual-permeability",
      "architectural-form-richness",
      "campus-symbol-density"
    ]);
    expect(dimensions.flatMap((dimension) => dimension.indicators)).toHaveLength(12);
    expect(dimensions.reduce((sum, dimension) => sum + dimension.weight, 0)).toBeCloseTo(1, 8);
    dimensions.forEach((dimension) => {
      expect(dimension.indicators.reduce((sum, indicator) => sum + indicator.weight, 0)).toBeCloseTo(1, 8);
      expect(dimension.mock).toBe(true);
    });
  });
});
