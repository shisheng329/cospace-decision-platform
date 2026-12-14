import { describe, expect, it } from "vitest";
import type { DecisionContextBundle } from "@/domain/decision";
import type { LayoutTransaction } from "@/domain/layout";
import { generateDecisionInsights } from "@/engines/decision-engine/insights";
import { decisionMetricCatalogFixture } from "./fixtures/decision-context";

function bundle(score: number): DecisionContextBundle {
  return {
    context: {
      projectId: "project",
      designId: "design",
      workingRevisionId: "revision",
      projectVersion: "v1",
      placements: [],
      availableSpaceUnits: [],
      grid: { rows: 2, cols: 2, cellSizeM: 8, surfaceRevision: "surface", surfaces: [] },
      spatialAnalysisParameters: { sunlight: { azimuthDeg: 135, elevationDeg: 42 }, wind: { directionDeg: 315, referenceSpeed: 4 }, visibility: { defaultEyeHeightM: 1.6 } },
      allowedOperations: ["add", "move", "rotate", "remove"],
      constraints: { maxPlacedUnits: 20, allowedCellCount: 4, lockedPlacementIds: [] },
      scoringRuleVersion: "rules",
      simulationRuleVersion: "simulation-rules",
      metricCatalogRevision: "c".repeat(64),
      metricCatalog: decisionMetricCatalogFixture,
      analysisResults: [{ layerId: "green-ratio", status: "valid", formulaVersion: "v1", inputFingerprint: "input", summary: { overallScore: score, cellCount: 4, min: 0, max: 1, unit: "ratio" } }]
    },
    contextFingerprint: "context"
  };
}

describe("DecisionInsight generation", () => {
  it("creates a bounded insight after a formal operation", () => {
    const transaction: LayoutTransaction = { id: "tx-1", label: "Move", source: "user", createdAt: "2026-08-02T00:00:00.000Z", operations: [{ id: "move-1", kind: "move", before: { id: "p1", spaceUnitId: "u1", row: 0, col: 0, rotationDeg: 0 }, after: { id: "p1", spaceUnitId: "u1", row: 1, col: 1, rotationDeg: 0 } }] };
    const insights = generateDecisionInsights({ before: bundle(60), after: bundle(58), transaction });
    expect(insights).toHaveLength(1);
    expect(insights[0].severity).toBe("warning");
    const tiny = generateDecisionInsights({ before: bundle(60), after: bundle(59.998), transaction });
    expect(tiny[0].description).toContain("基本不变");
    expect(insights[0].relatedPlacementIds).toEqual(["p1"]);
    expect(insights[0].evidence.some((item) => item.label === "综合表现变化")).toBe(true);
  });

  it("never emits more than three feedback items", () => {
    const operations = ["add", "move", "rotate", "remove"] as const;
    const transaction: LayoutTransaction = { id: "tx-2", label: "Batch", source: "candidate", createdAt: "2026-08-02T00:00:00.000Z", operations: operations.map((kind, index) => kind === "add" || kind === "remove" ? { id: `op-${index}`, kind, placement: { id: `p-${index}`, spaceUnitId: "u1", row: index, col: 0, rotationDeg: 0 } } : { id: `op-${index}`, kind, before: { id: `p-${index}`, spaceUnitId: "u1", row: index, col: 0, rotationDeg: 0 }, after: { id: `p-${index}`, spaceUnitId: "u1", row: index, col: 1, rotationDeg: 0 } }) } as LayoutTransaction;
    expect(generateDecisionInsights({ after: bundle(60), transaction }).length).toBeLessThanOrEqual(3);
  });

  it("marks non-mutating impact checks as analysis intents", () => {
    const addTransaction: LayoutTransaction = { id: "tx-add", label: "Add", source: "user", createdAt: "2026-08-09T00:00:00.000Z", operations: [{ id: "add-1", kind: "add", placement: { id: "p-add", spaceUnitId: "u1", row: 0, col: 0, rotationDeg: 0 } }] };
    expect(generateDecisionInsights({ after: bundle(60), transaction: addTransaction })[0]).toMatchObject({ suggestedIntentMode: "analysis" });

    const moveTransaction: LayoutTransaction = { id: "tx-move", label: "Move", source: "user", createdAt: "2026-08-09T00:00:00.000Z", operations: [{ id: "move-1", kind: "move", before: { id: "p1", spaceUnitId: "u1", row: 0, col: 0, rotationDeg: 0 }, after: { id: "p1", spaceUnitId: "u1", row: 1, col: 1, rotationDeg: 0 } }] };
    expect(generateDecisionInsights({ after: bundle(60), transaction: moveTransaction })[0]).toMatchObject({ suggestedIntentMode: "analysis" });
  });
});
