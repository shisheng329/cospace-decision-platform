import { describe, expect, it } from "vitest";
import { evaluateEnvironment, resolveOutdoorAnalysisCells } from "@/engines/environment-engine";
import { buildEvaluationContext } from "@/engines/evaluation-context";
import { evaluateLayoutBundle, ScoringParameterResolver } from "@/engines/scoring-engine/platform-v2";
import { JsonProjectRepository } from "@/repositories";

const repository = new JsonProjectRepository();

async function environmentFixture() {
  const project = await repository.getProjectOrThrow("dtwin-student-community");
  const layout = { placedUnits: [
    { id: "building", spaceUnitId: "arch-study-knowledge", row: 1, col: 1, rotationDeg: 0 },
    { id: "landscape", spaceUnitId: "land-social-event", row: 7, col: 10, rotationDeg: 0 }
  ] };
  const context = buildEvaluationContext(project, layout);
  const parameters = new ScoringParameterResolver(project.scoringTargets);
  return { project, context, parameters };
}

describe("platform_v2 environmental evaluation", () => {
  it("uses every valid unbuilt site cell and preserves explicit landscape attributes", async () => {
    const { context } = await environmentFixture();
    const cells = resolveOutdoorAnalysisCells(context);
    const buildingKeys = new Set(context.cells.building.map((cell) => `${cell.row}:${cell.col}`));
    const expectedCount = context.cells.allowed.filter((cell) => !buildingKeys.has(`${cell.row}:${cell.col}`)).length;

    expect(cells.length).toBeGreaterThan(0);
    expect(cells).toHaveLength(expectedCount);
    expect(new Set(cells.map((cell) => `${cell.row}:${cell.col}`)).size).toBe(cells.length);
    expect(cells.every((cell) => !buildingKeys.has(`${cell.row}:${cell.col}`))).toBe(true);

    const landscapeCell = cells.find((cell) => cell.source === "landscape");
    expect(landscapeCell).toBeDefined();
    expect(landscapeCell?.greenRatio).toBeGreaterThan(0);

    const unoccupiedCell = cells.find((cell) => cell.source === "unoccupied_site");
    expect(unoccupiedCell).toMatchObject({ greenRatio: 0, visualPermeability: 1, windBlockageFactor: 0 });
  });

  it("returns no outdoor cells when every valid cell is occupied by buildings", async () => {
    const { context } = await environmentFixture();
    const fullyBuiltContext = {
      ...context,
      cells: {
        ...context.cells,
        building: context.cells.allowed
      }
    };

    expect(resolveOutdoorAnalysisCells(fullyBuiltContext)).toEqual([]);
  });

  it("uses a deterministic outdoor-cell fallback only when explicit viewpoints are absent", async () => {
    const project = await repository.getProjectOrThrow("dtwin-student-community");
    const context = buildEvaluationContext(project, {
      placedUnits: [
        { id: "building", spaceUnitId: "arch-study-knowledge", row: 1, col: 1, rotationDeg: 0 }
      ]
    });
    const parameters = new ScoringParameterResolver(project.scoringTargets);

    const first = evaluateEnvironment(context, parameters);
    const second = evaluateEnvironment(context, parameters);
    expect(first.indicators.visual_permeability_v2.status).toBe("estimated");
    expect(first.indicators.visual_permeability_v2.inputs.viewpointSource).toBe("fallback_outdoor_cells");
    expect(first.indicators.visual_permeability_v2.warnings).toContain("VISIBILITY_FALLBACK_OUTDOOR_CELLS");
    expect(first.indicators.visual_permeability_v2).toEqual(second.indicators.visual_permeability_v2);
    expect(first.layers).toHaveLength(4);
    expect(first.layers.map((layer) => layer.layerId)).toEqual(["green-ratio", "sunlight", "wind", "visibility"]);

    const explicitCell = first.outdoorCells[0];
    if (!explicitCell) throw new Error("Expected at least one outdoor cell.");
    const explicitContext = {
      ...context,
      cells: {
        ...context.cells,
        explicitPublic: [{ row: explicitCell.row, col: explicitCell.col }]
      }
    };
    const explicitResult = evaluateEnvironment(explicitContext, parameters);
    expect(explicitResult.indicators.visual_permeability_v2.status).toBe("complete");
    expect(explicitResult.indicators.visual_permeability_v2.warnings).toEqual([]);
  });

  it("produces scalar and vector layers from the same deterministic evaluation", async () => {
    const { context, parameters } = await environmentFixture();
    const first = evaluateEnvironment(context, parameters);
    const second = evaluateEnvironment(context, parameters);
    expect(first.layers.map((layer) => layer.layerId)).toEqual(["green-ratio", "sunlight", "wind", "visibility"]);
    expect(first.layers).toEqual(second.layers);
    expect(first.indicators).toEqual(second.indicators);
    for (const layer of first.layers) {
      if (layer.kind === "vector-grid") expect(layer.cells.every((cell) => Number.isFinite(cell.magnitude))).toBe(true);
      else expect(layer.cells.every((cell) => Number.isFinite(cell.value))).toBe(true);
    }
  });

  it.each([["15:00", 6], ["14:45", 5.75], ["09:10", 1 / 6]] as const)(
    "counts only elapsed sunlight through %s on an unobstructed site",
    async (end, hours) => {
      const { project } = await environmentFixture();
      const context = buildEvaluationContext(project, { placedUnits: [] });
      const parameters = new ScoringParameterResolver({
        ...project.scoringTargets,
        parameters: project.scoringTargets.parameters.map(p => p.id === "sl_end_time" ? { ...p, value: end } : p)
      });
      const result = evaluateEnvironment(context, parameters);
      expect(result.indicators.sunlight_v2.rawValue).toBeCloseTo(hours, 9);
      const sunlight = result.layers.find(layer => layer.layerId === "sunlight");
      expect(sunlight?.max).toBeCloseTo(hours, 9);
      expect(sunlight?.min).toBeCloseTo(hours, 9);
    }
  );

  it("marks sunlight and wind as simplified estimates", async () => {
    const { context, parameters } = await environmentFixture();
    const result = evaluateEnvironment(context, parameters);
    expect(result.indicators.sunlight_v2.status).toBe("estimated");
    expect(result.indicators.wind_v2.status).toBe("estimated");
    expect(result.indicators.visual_permeability_v2.status).toBe("complete");
    expect(result.indicators.sunlight_v2.warnings).toContain("SUNLIGHT_SIMPLIFIED_ESTIMATE");
    expect(result.indicators.wind_v2.warnings).toContain("WIND_SIMPLIFIED_ESTIMATE");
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
