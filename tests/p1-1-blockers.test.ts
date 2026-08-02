import { describe, expect, it } from "vitest";
import type { ProjectSpaceUnitCodeRegistry } from "@/domain/types";
import { buildEvaluationContext } from "@/engines/evaluation-context";
import { evaluateEnvironment, resolveGreenAnalysisCells } from "@/engines/environment-engine";
import { ScoringParameterResolver } from "@/engines/scoring-engine/platform-v2";
import { JsonProjectRepository } from "@/repositories";
import { LocalStorageProjectSpaceUnitCodeRepository, ProjectSpaceUnitCodeRegistryError } from "@/repositories";

describe("P1.1 green coverage and registry safety", () => {
  it("includes dynamic building cells with a finite green value", async () => {
    const project = await new JsonProjectRepository().getProjectOrThrow("dtwin-student-community");
    const placedUnits = [{ id: "building", spaceUnitId: "arch-study-knowledge", row: 1, col: 1, rotationDeg: 0 }];
    const context = buildEvaluationContext(project, { placedUnits });
    const greenCells = resolveGreenAnalysisCells(context);
    const result = evaluateEnvironment(context, new ScoringParameterResolver(project.scoringTargets));
    const green = result.layers.find((layer) => layer.layerId === "green-ratio");
    const buildingCell = context.cells.building[0];
    expect(buildingCell).toBeDefined();
    const greenCellsResult = green?.kind === "scalar-grid" ? green.cells : [];
    const value = greenCellsResult.find((cell) => cell.row === buildingCell?.row && cell.col === buildingCell?.col)?.value;
    expect(value).toEqual(expect.any(Number));
    expect(Number.isFinite(value)).toBe(true);
    expect(greenCellsResult).toHaveLength(greenCells.length);
  });

  it("keeps an explicit greenRatio of zero as a valid zero value", async () => {
    const source = await new JsonProjectRepository().getProjectOrThrow("dtwin-student-community");
    const project = {
      ...source,
      baseUnits: source.baseUnits.map((unit) => unit.id === "base-arch-a"
        ? { ...unit, evaluation: unit.evaluation ? { ...unit.evaluation, greenRatio: 0 } : unit.evaluation, metrics: { ...unit.metrics, greenRatio: 0 } }
        : unit)
    };
    const context = buildEvaluationContext(project, { placedUnits: [{ id: "building", spaceUnitId: "arch-study-knowledge", row: 1, col: 1, rotationDeg: 0 }] });
    const result = evaluateEnvironment(context, new ScoringParameterResolver(project.scoringTargets));
    const green = result.layers.find((layer) => layer.layerId === "green-ratio");
    expect((green?.kind === "scalar-grid" ? green.cells : []).some((cell) => cell.value === 0)).toBe(true);
  });

  it("records invalid green values while falling back safely", async () => {
    const source = await new JsonProjectRepository().getProjectOrThrow("dtwin-student-community");
    const project = { ...source, baseUnits: source.baseUnits.map((unit) => unit.id === "base-arch-a" ? { ...unit, evaluation: unit.evaluation ? { ...unit.evaluation, greenRatio: Number.NaN } : unit.evaluation } : unit) };
    const context = buildEvaluationContext(project, { placedUnits: [{ id: "building", spaceUnitId: "arch-study-knowledge", row: 1, col: 1, rotationDeg: 0 }] });
    const green = evaluateEnvironment(context, new ScoringParameterResolver(project.scoringTargets)).layers.find((layer) => layer.layerId === "green-ratio");
    expect(green?.warnings).toContain("INVALID_GREEN_VALUE");
    expect(green?.kind === "scalar-grid" ? green.cells.every((cell) => Number.isFinite(cell.value) && cell.value >= 0 && cell.value <= 100) : false).toBe(true);
  });

  it("does not return an in-memory registry when persistence fails", () => {
    const initial: ProjectSpaceUnitCodeRegistry = { projectId: "project", codeBySpaceUnitId: { known: "A" }, reservedCodes: ["A"] };
    const storage = {
      getItem: () => null,
      setItem: () => { throw new Error("quota"); },
      removeItem: () => undefined,
      clear: () => undefined,
      key: () => null,
      length: 0
    } as Storage;
    expect(() => new LocalStorageProjectSpaceUnitCodeRepository(storage).resolve(initial, [{ id: "new-unit" }])).toThrow(ProjectSpaceUnitCodeRegistryError);
  });
});
