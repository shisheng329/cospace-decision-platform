import { describe, expect, it } from "vitest";
import { resolveLayerAnalysisCells, evaluateEnvironment } from "@/engines/environment-engine";
import { buildEvaluationContext } from "@/engines/evaluation-context";
import { resolveGridSurface, resolveProbeSurfaceCells } from "@/engines/grid-surface-engine";
import { analyzeVisibilityProbe, validateVisibilityProbe } from "@/engines/visibility-analysis-engine";
import { ScoringParameterResolver } from "@/engines/scoring-engine/platform-v2";
import { JsonProjectRepository } from "@/repositories";

const repository = new JsonProjectRepository();

describe("P1.1 grid surface semantics", () => {
  it("keeps explicit roads in analysis and probe domains without treating them as obstructions", async () => {
    const project = await repository.getProjectOrThrow("dtwin-student-community");
    const road = project.grid.blockedCells[0];
    const surface = resolveGridSurface(project).find((cell) => cell.row === road.row && cell.col === road.col);
    const context = buildEvaluationContext(project, { placedUnits: [] });
    const layer = resolveLayerAnalysisCells(context);
    expect(surface).toMatchObject({ surface: "road", analysisEnabled: true, probeAllowed: true, visibilityTraversable: true });
    expect(layer.some((cell) => cell.row === road.row && cell.col === road.col)).toBe(true);
    expect(resolveProbeSurfaceCells(project)).toContainEqual(road);
    expect(validateVisibilityProbe(project, [], { id: "road-probe", ...road, eyeHeightM: 1.6, headingDeg: 90, horizontalFovDeg: 90, maxDistanceM: 40 })).toEqual([]);
  });

  it("does not assign values outside the configured site and only returns dynamic placements as blockers", async () => {
    const project = await repository.getProjectOrThrow("dtwin-student-community");
    const restricted = { ...project, grid: { ...project.grid, surfaceCells: [...(project.grid.surfaceCells ?? []), { row: 12, col: 17, surface: "outside" as const }] } };
    const context = buildEvaluationContext(restricted, { placedUnits: [{ id: "building", spaceUnitId: "arch-study-knowledge", row: 1, col: 1, rotationDeg: 0 }] });
    const layers = evaluateEnvironment(context, new ScoringParameterResolver(restricted.scoringTargets)).layers;
    expect(layers.every((layer) => !layer.cells.some((cell) => cell.row === 12 && cell.col === 17))).toBe(true);
    const result = analyzeVisibilityProbe(restricted, [{ id: "building", spaceUnitId: "arch-study-knowledge", row: 1, col: 1, rotationDeg: 0 }], { id: "probe", row: 1, col: 0, eyeHeightM: 1.6, headingDeg: 90, horizontalFovDeg: 20, maxDistanceM: 60 });
    expect(result.dominantBlockingPlacementId).toBe("building");
  });

  it("honours explicitly enabled restricted analysis without permitting a probe by default", async () => {
    const project = await repository.getProjectOrThrow("dtwin-student-community");
    const restricted = { ...project, grid: { ...project.grid, surfaceCells: [{ row: 0, col: 0, surface: "restricted" as const, analysisEnabled: true }] } };
    const context = buildEvaluationContext(restricted, { placedUnits: [] });
    expect(resolveLayerAnalysisCells(context)).toContainEqual({ row: 0, col: 0, source: "unoccupied_site", greenRatio: 0, visualPermeability: 1, windBlockageFactor: 0 });
    expect(resolveProbeSurfaceCells(restricted)).not.toContainEqual({ row: 0, col: 0 });
  });
});