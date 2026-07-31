import { describe, expect, it } from "vitest";
import { buildEvaluationContext } from "@/engines/evaluation-context";
import {
  accessibilityFactor,
  analyzePathConflicts,
  buildSharedPathEvaluation,
  calculateCirculationConflict,
  calculateServiceAccessibility,
  ScoringParameterResolver
} from "@/engines/scoring-engine/platform-v2";
import { JsonProjectRepository } from "@/repositories";

const repository = new JsonProjectRepository();

describe("platform_v2 accessibility and circulation", () => {
  it.each([[0, 1], [60, 1], [90, 0.5], [120, 0], [null, 0]])("maps distance %s to accessibility %s", (distance, expected) => {
    expect(accessibilityFactor(distance, 60, 120)).toBe(expected);
  });

  it("uses one shared set of grid-shortest paths for S12 and S22", async () => {
    const project = await repository.getProjectOrThrow("dtwin-student-community");
    const context = buildEvaluationContext(project, { placedUnits: [{ id: "study", spaceUnitId: "arch-study-knowledge", row: 4, col: 4, rotationDeg: 0 }] });
    const parameters = new ScoringParameterResolver(project.scoringTargets);
    const paths = buildSharedPathEvaluation(context, parameters);
    const shared = { paths };
    expect(paths.demandPaths.length).toBeGreaterThan(0);
    expect(paths.demandPaths.some((path) => path.distanceM === 0)).toBe(true);
    expect(calculateServiceAccessibility(context, parameters, shared).status).toBe("complete");
    expect(["complete", "incomplete"]).toContain(calculateCirculationConflict(context, parameters, shared).status);
  });

  it("caps each conflicting path pair and detects crossing, overlap, and opposite flow", () => {
    const vertical = [{ row: 0, col: 1 }, { row: 1, col: 1 }, { row: 2, col: 1 }];
    const horizontal = [{ row: 1, col: 0 }, { row: 1, col: 1 }, { row: 1, col: 2 }];
    const crossing = analyzePathConflicts([vertical, horizontal], 0.5, 1);
    expect(crossing.crossingPairCount).toBe(1);
    expect(crossing.weightedConflict).toBe(1);
    expect(crossing.conflictRatio).toBe(1);
    const opposite = analyzePathConflicts([vertical, [...vertical].reverse()], 0.5, 1);
    expect(opposite.oppositePairCount).toBe(1);
    expect(opposite.weightedConflict).toBe(1);
  });

  it("returns a perfect circulation score for one valid path", async () => {
    const project = await repository.getProjectOrThrow("dtwin-student-community");
    const context = buildEvaluationContext(project, { placedUnits: [] });
    const parameters = new ScoringParameterResolver(project.scoringTargets);
    const output = calculateCirculationConflict(context, parameters, { paths: { demandPaths: [], validPaths: [[{ row: 0, col: 5 }, { row: 0, col: 6 }]] } });
    expect(output.status).toBe("complete");
    expect(output.score).toBe(100);
    expect(output.rawValue).toBe(0);
  });
});