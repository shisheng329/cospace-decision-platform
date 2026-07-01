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
    const greenLayout = { placedUnits: [{ id: "placed-green", spaceUnitId: "space-green-yard", row: 1, col: 1, rotationDeg: 0 }] };
    const towerLayout = { placedUnits: [{ id: "placed-tower", spaceUnitId: "space-residential-tower", row: 1, col: 1, rotationDeg: 0 }] };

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
    const layout = { placedUnits: [{ id: "placed-1", spaceUnitId: "space-learning-hub", row: 1, col: 1, rotationDeg: 0 }] };
    const result = new SimulationEngine().run(project, layout, project.simulationRuleSet);

    expect(result.mock).toBe(true);
    expect(result.layers).toHaveLength(project.simulationRuleSet.layers.length);
    result.layers.forEach((layer) => {
      expect(layer.status).toBe("ready");
      expect(layer.score).toBeGreaterThanOrEqual(0);
      expect(layer.score).toBeLessThanOrEqual(100);
    });
  });
});
