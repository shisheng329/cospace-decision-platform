import { describe, expect, it } from "vitest";
import { buildEvaluationContext } from "@/engines/evaluation-context";
import {
  calculateCultureSymbolDensity,
  calculateFormDiversity,
  calculateFunctionalCoverage,
  calculateGreenRatio,
  calculateTheoreticalMaxSse,
  evaluateLayout,
  ScoringParameterResolver
} from "@/engines/scoring-engine/platform-v2";
import { JsonProjectRepository } from "@/repositories";

const repository = new JsonProjectRepository();

async function fixture() {
  const project = await repository.getProjectOrThrow("dtwin-student-community");
  const context = buildEvaluationContext(project, { placedUnits: [] });
  return { project, context, parameters: new ScoringParameterResolver(project.scoringTargets) };
}

describe("platform_v2 statistical scoring", () => {
  it("derives the theoretical functional SSE maximum from targets", async () => {
    const { parameters } = await fixture();
    const target = ["learning", "living", "health", "social", "commercial", "innovation"].map((category) => parameters.getNumber(`fc_expected_${category}`));
    expect(calculateTheoreticalMaxSse(target)).toBeCloseTo(1.01484668, 8);
  });

  it("scores the target functional distribution at 100 and empty demand incomplete", async () => {
    const { context, parameters } = await fixture();
    const empty = calculateFunctionalCoverage(context, parameters);
    expect(empty.status).toBe("incomplete");
    const targetContext = { ...context, demand: { ...context.demand, categoryTotals: {
      learning: parameters.getNumber("fc_expected_learning"), living: parameters.getNumber("fc_expected_living"),
      health: parameters.getNumber("fc_expected_health"), social: parameters.getNumber("fc_expected_social"),
      commercial: parameters.getNumber("fc_expected_commercial"), innovation: parameters.getNumber("fc_expected_innovation")
    } } };
    expect(calculateFunctionalCoverage(targetContext, parameters).score).toBeCloseTo(100, 10);
  });

  it.each([[0, 0], [0.25, 60], [0.3, 80], [0.35, 100]])("keeps green scoring continuous at ratio %s", async (ratio, expected) => {
    const { context, parameters } = await fixture();
    const result = calculateGreenRatio({ ...context, areas: { ...context.areas, occupiedAreaM2: 100, greenAreaM2: ratio * 100 } }, parameters);
    expect(result.score).toBeCloseTo(expected, 8);
  });

  it("scores form diversity and culture density from expanded Base Unit counts", async () => {
    const { context, parameters } = await fixture();
    const diverse = calculateFormDiversity({ ...context, counts: { buildingTypes: { A: 1, B: 1, C: 1, D: 1, E: 1, F: 1 }, culturalSymbols: 0 } }, parameters);
    const single = calculateFormDiversity({ ...context, counts: { buildingTypes: { A: 6, B: 0, C: 0, D: 0, E: 0, F: 0 }, culturalSymbols: 0 } }, parameters);
    expect(diverse.score).toBeCloseTo(100, 8);
    expect(single.score).toBe(0);
    const culture = calculateCultureSymbolDensity({ ...context, site: { ...context.site, effectiveDevelopableAreaM2: 10000 }, counts: { ...context.counts, culturalSymbols: 5 } }, parameters);
    expect(culture.rawValue).toBe(5);
    expect(culture.score).toBe(50);
  });

  it("does not create an overall score while required indicators are incomplete", async () => {
    const { project, context } = await fixture();
    const result = evaluateLayout(context, project.scoringRuleSet, project.scoringTargets, "empty");
    expect(result.formulaVersion).toBe("platform_v2");
    expect(result.completion.completedIndicators).toBe(7);
    expect(result.overallScore).toBeNull();
    expect(result.dimensions).toHaveLength(5);
  });
});