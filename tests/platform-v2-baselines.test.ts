import { describe, expect, it } from "vitest";
import type { PlacedSpaceUnit } from "@/domain/types";
import { buildEvaluationContext } from "@/engines/evaluation-context";
import { evaluateLayoutBundle } from "@/engines/scoring-engine/platform-v2";
import { JsonProjectRepository } from "@/repositories";

const repository = new JsonProjectRepository();

const baselineLayouts: Array<{ name: string; placedUnits: PlacedSpaceUnit[] }> = [
  { name: "empty", placedUnits: [] },
  {
    name: "single",
    placedUnits: [{ id: "single-study", spaceUnitId: "arch-study-knowledge", row: 4, col: 4, rotationDeg: 0 }]
  },
  {
    name: "complete-combination",
    placedUnits: [
      { id: "study", spaceUnitId: "arch-study-knowledge", row: 1, col: 1, rotationDeg: 0 },
      { id: "living", spaceUnitId: "arch-life-leisure", row: 1, col: 7, rotationDeg: 90 },
      { id: "health", spaceUnitId: "arch-health-sport", row: 4, col: 1, rotationDeg: 0 },
      { id: "social", spaceUnitId: "arch-social-event", row: 4, col: 7, rotationDeg: 90 },
      { id: "business", spaceUnitId: "arch-business-catering", row: 7, col: 1, rotationDeg: 0 },
      { id: "innovation", spaceUnitId: "arch-innovation-entrepreneurship", row: 7, col: 7, rotationDeg: 90 },
      { id: "landscape", spaceUnitId: "land-social-event", row: 10, col: 12, rotationDeg: 0 }
    ]
  }
];

function stableResult<T extends { generatedAt: string }>(result: T) {
  return { ...result, generatedAt: "deterministic" };
}

describe("platform_v2 baseline layouts and performance", () => {
  it("evaluates empty, single, and complete-combination baselines deterministically", async () => {
    const project = await repository.getProjectOrThrow("dtwin-student-community");
    const benchmarks: Array<{ name: string; contextMs: number; evaluationMs: number; completed: number; overall: number | null }> = [];

    for (const baseline of baselineLayouts) {
      const contextStarted = performance.now();
      const context = buildEvaluationContext(project, { placedUnits: baseline.placedUnits });
      const contextMs = performance.now() - contextStarted;
      const evaluationStarted = performance.now();
      const first = evaluateLayoutBundle(context, project.scoringRuleSet, project.scoringTargets, baseline.name);
      const evaluationMs = performance.now() - evaluationStarted;
      const second = evaluateLayoutBundle(buildEvaluationContext(project, { placedUnits: baseline.placedUnits }), project.scoringRuleSet, project.scoringTargets, baseline.name);

      expect(stableResult(first.evaluationResult)).toEqual(stableResult(second.evaluationResult));
      expect(first.environmentLayers).toEqual(second.environmentLayers);
      expect(first.evaluationResult.completion.totalIndicators).toBe(12);
      for (const dimension of first.evaluationResult.dimensions) {
        if (dimension.score !== null) expect(dimension.score).toBeGreaterThanOrEqual(0);
        if (dimension.score !== null) expect(dimension.score).toBeLessThanOrEqual(100);
      }
      expect(contextMs).toBeLessThan(500);
      expect(evaluationMs).toBeLessThan(1000);
      benchmarks.push({
        name: baseline.name,
        contextMs: Number(contextMs.toFixed(2)),
        evaluationMs: Number(evaluationMs.toFixed(2)),
        completed: first.evaluationResult.completion.completedIndicators,
        overall: first.evaluationResult.overallScore
      });
    }

    expect(benchmarks[0]).toMatchObject({ name: "empty", completed: 7, overall: null });
    expect(benchmarks[1]?.completed).toBeGreaterThan(benchmarks[0]?.completed ?? 0);
    expect(benchmarks[2]?.completed).toBe(12);
    expect(benchmarks[2]?.overall).not.toBeNull();
    console.info("platform_v2 benchmarks", benchmarks);
  });
});