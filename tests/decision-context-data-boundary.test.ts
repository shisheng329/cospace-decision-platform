import { describe, expect, it } from "vitest";
import { buildDecisionContext, DecisionContextDataError } from "@/engines/decision-engine/context";
import { JsonProjectRepository } from "@/repositories";
import { populatedDecisionLayoutFixture } from "./fixtures/p2-4-populated-layout";

describe("decision context legacy data boundary", () => {
  it("builds a populated building-and-landscape context with stable display codes", async () => {
    const project = await new JsonProjectRepository().getProjectOrThrow("dtwin-student-community");
    const placedUnits = populatedDecisionLayoutFixture(project);
    const first = await buildDecisionContext({ project, placedUnits, workingRevisionId: "populated-revision" });
    const restored = await buildDecisionContext({ project, placedUnits: structuredClone(placedUnits), workingRevisionId: "populated-revision" });
    expect(first.context.placements.length).toBeGreaterThan(4);
    expect(first.context.placements.filter((placement) => Boolean(placement.displayCode)).length).toBeGreaterThan(0);
    expect(restored.contextFingerprint).toBe(first.contextFingerprint);
  });

  it("rejects non-finite historical placement values before fingerprinting", async () => {
    const project = await new JsonProjectRepository().getProjectOrThrow("dtwin-student-community");
    await expect(buildDecisionContext({
      project,
      placedUnits: [{ id: "legacy-nan", spaceUnitId: project.spaceUnits[0]!.id, row: Number.NaN, col: 0, rotationDeg: 0 }],
      workingRevisionId: "legacy-revision"
    })).rejects.toMatchObject({ name: "DecisionContextDataError", code: "non_finite_numeric" } satisfies Partial<DecisionContextDataError>);
  });

  it("rejects orphan SpaceUnit references at the context boundary", async () => {
    const project = await new JsonProjectRepository().getProjectOrThrow("dtwin-student-community");
    await expect(buildDecisionContext({
      project,
      placedUnits: [{ id: "legacy-orphan", spaceUnitId: "missing-space-unit", row: 0, col: 0, rotationDeg: 0 }],
      workingRevisionId: "legacy-revision"
    })).rejects.toMatchObject({ name: "DecisionContextDataError", code: "placement_reference" } satisfies Partial<DecisionContextDataError>);
  });
});
