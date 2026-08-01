import { describe, expect, it } from "vitest";
import type { PlacedSpaceUnit, Project, VisibilityProbe } from "@/domain/types";
import { buildEvaluationContext } from "@/engines/evaluation-context";
import { evaluateEnvironment, resolveGreenAnalysisCells, resolveLayerAnalysisCells } from "@/engines/environment-engine";
import { ScoringParameterResolver } from "@/engines/scoring-engine/platform-v2";
import {
  analyzeVisibilityProbe,
  createDefaultVisibilityProbe,
  defaultVisibilityMaxDistanceM,
  headingToWorldVector,
  normalizeHeadingDeg,
  resolveVisibilityAllowedCells,
  validateVisibilityProbe
} from "@/engines/visibility-analysis-engine";
import { JsonProjectRepository } from "@/repositories";

const repository = new JsonProjectRepository();

async function fixture(placedUnits: PlacedSpaceUnit[] = []) {
  const project = await repository.getProjectOrThrow("dtwin-student-community");
  const context = buildEvaluationContext(project, { placedUnits });
  const parameters = new ScoringParameterResolver(project.scoringTargets);
  return { project, context, parameters };
}

function firstLegalProbeCell(project: Project, placedUnits: PlacedSpaceUnit[]) {
  const context = buildEvaluationContext(project, { placedUnits });
  const occupied = new Set(context.cells.occupied.map((cell) => `${cell.row}:${cell.col}`));
  const blocked = new Set(project.grid.blockedCells.map((cell) => `${cell.row}:${cell.col}`));
  const cell = resolveVisibilityAllowedCells(project).find((candidate) => !occupied.has(`${candidate.row}:${candidate.col}`) && !blocked.has(`${candidate.row}:${candidate.col}`));
  if (!cell) throw new Error("Fixture has no legal probe cell.");
  return cell;
}

describe("P1 spatial analysis contracts", () => {
  it("returns scalar grids over the semantic analysis domain and a vector wind grid", async () => {
    const placedUnits: PlacedSpaceUnit[] = [
      { id: "building", spaceUnitId: "arch-study-knowledge", row: 1, col: 1, rotationDeg: 0 },
      { id: "landscape", spaceUnitId: "land-social-event", row: 7, col: 10, rotationDeg: 0 }
    ];
    const { context, parameters } = await fixture(placedUnits);
    const result = evaluateEnvironment(context, parameters);
    const green = result.layers.find((layer) => layer.layerId === "green-ratio");
    const sunlight = result.layers.find((layer) => layer.layerId === "sunlight");
    const wind = result.layers.find((layer) => layer.layerId === "wind");

    expect(green?.kind).toBe("scalar-grid");
    expect(sunlight?.kind).toBe("scalar-grid");
    expect(wind?.kind).toBe("vector-grid");
    expect(green?.cells).toHaveLength(resolveGreenAnalysisCells(context).length);
    expect(sunlight?.cells).toHaveLength(resolveLayerAnalysisCells(context).length);
    expect(wind?.cells).toHaveLength(resolveLayerAnalysisCells(context).length);
    expect(result.layers.every((layer) => layer.provenance.deterministic)).toBe(true);
    expect(result.layers.every((layer) => layer.provenance.source === "platform_v2")).toBe(true);
  });

  it("is deterministic and responds to a meaningful layout change", async () => {
    const base = [{ id: "building", spaceUnitId: "arch-study-knowledge", row: 1, col: 1, rotationDeg: 0 }] satisfies PlacedSpaceUnit[];
    const moved = [{ ...base[0], row: 8, col: 8 }] satisfies PlacedSpaceUnit[];
    const firstFixture = await fixture(base);
    const movedFixture = await fixture(moved);
    const first = evaluateEnvironment(firstFixture.context, firstFixture.parameters);
    const repeated = evaluateEnvironment(firstFixture.context, firstFixture.parameters);
    const changed = evaluateEnvironment(movedFixture.context, movedFixture.parameters);

    expect(first).toEqual(repeated);
    expect(changed.layers).not.toEqual(first.layers);
  });

  it("exposes finite wind direction and magnitude without random values", async () => {
    const { context, parameters } = await fixture([
      { id: "building", spaceUnitId: "arch-study-knowledge", row: 1, col: 1, rotationDeg: 0 }
    ]);
    const wind = evaluateEnvironment(context, parameters).layers.find((layer) => layer.kind === "vector-grid");
    expect(wind).toBeDefined();
    expect(wind?.cells.length).toBeGreaterThan(0);
    expect(wind?.cells.every((cell) =>
      Number.isFinite(cell.magnitude)
      && cell.magnitude >= 0
      && cell.magnitude <= 1
      && cell.directionDeg >= 0
      && cell.directionDeg < 360
    )).toBe(true);
  });
});

describe("P1 visibility probe", () => {
  it("freezes heading and default parameter conventions", async () => {
    const { project } = await fixture();
    const probe = createDefaultVisibilityProbe(project, resolveVisibilityAllowedCells(project)[0]);
    expect(probe.eyeHeightM).toBe(1.6);
    expect(probe.horizontalFovDeg).toBe(90);
    expect(probe.maxDistanceM).toBe(defaultVisibilityMaxDistanceM(project));
    expect(normalizeHeadingDeg(-90)).toBe(270);
    expect(headingToWorldVector(0)).toEqual({ x: 0, z: -1 });
    expect(headingToWorldVector(90).x).toBeCloseTo(1);
    expect(headingToWorldVector(90).z).toBeCloseTo(0);
  });

  it("rejects illegal cells and invalid probe parameters", async () => {
    const { project } = await fixture();
    const probe: VisibilityProbe = {
      id: "invalid",
      row: -1,
      col: -1,
      eyeHeightM: 0.1,
      headingDeg: Number.NaN,
      horizontalFovDeg: 5,
      maxDistanceM: 999
    };
    expect(validateVisibilityProbe(project, [], probe)).toEqual(expect.arrayContaining([
      "PROBE_CELL_NOT_ALLOWED",
      "PROBE_EYE_HEIGHT_OUT_OF_RANGE",
      "PROBE_HEADING_INVALID",
      "PROBE_FOV_OUT_OF_RANGE",
      "PROBE_DISTANCE_OUT_OF_RANGE"
    ]));
    expect(analyzeVisibilityProbe(project, [], probe).status).toBe("invalid");
  });

  it("samples the requested FOV deterministically and records provenance", async () => {
    const { project } = await fixture();
    const cell = firstLegalProbeCell(project, []);
    const probe = { ...createDefaultVisibilityProbe(project, cell), headingDeg: 90, horizontalFovDeg: 60 };
    const first = analyzeVisibilityProbe(project, [], probe);
    const second = analyzeVisibilityProbe(project, [], probe);

    expect(first).toEqual(second);
    expect(first.rays).toHaveLength(13);
    expect(first.rays[0]?.headingDeg).toBe(60);
    expect(first.rays.at(-1)?.headingDeg).toBe(120);
    expect(first.provenance).toMatchObject({ source: "heuristic", deterministic: true });
    expect(first.warnings).toContain("VISIBILITY_SIMPLIFIED_ENVELOPE_HEURISTIC");
  });

  it("detects obstruction and identifies the dominant blocking SpaceUnit", async () => {
    const { project } = await fixture();
    const building: PlacedSpaceUnit = {
      id: "blocking-building",
      spaceUnitId: "arch-study-knowledge",
      row: 6,
      col: 6,
      rotationDeg: 0
    };
    const context = buildEvaluationContext(project, { placedUnits: [building] });
    const occupied = new Set(context.cells.occupied.map((cell) => `${cell.row}:${cell.col}`));
    const allowed = new Set(resolveVisibilityAllowedCells(project).map((cell) => `${cell.row}:${cell.col}`));
    const buildingCells = context.instances.filter((instance) => instance.placementId === building.id).flatMap((instance) => instance.cells);
    const directions = [
      { row: -1, col: 0, headingDeg: 180 },
      { row: 0, col: 1, headingDeg: 270 },
      { row: 1, col: 0, headingDeg: 0 },
      { row: 0, col: -1, headingDeg: 90 }
    ];
    const adjacent = buildingCells.flatMap((cell) => directions.map((direction) => ({
      cell: { row: cell.row + direction.row, col: cell.col + direction.col },
      headingDeg: direction.headingDeg
    }))).find((candidate) => allowed.has(`${candidate.cell.row}:${candidate.cell.col}`) && !occupied.has(`${candidate.cell.row}:${candidate.cell.col}`));
    if (!adjacent) throw new Error("Fixture building has no adjacent legal probe cell.");
    const probe = { ...createDefaultVisibilityProbe(project, adjacent.cell), headingDeg: adjacent.headingDeg, horizontalFovDeg: 20 };
    const result = analyzeVisibilityProbe(project, [building], probe);

    expect(result.status).toBe("estimated");
    expect(result.rays.some((ray) => ray.blockingPlacementId === building.id)).toBe(true);
    expect(result.rays.some((ray) => ray.classification !== "visible")).toBe(true);
    expect(result.dominantBlockingPlacementId).toBe(building.id);
  });
});
