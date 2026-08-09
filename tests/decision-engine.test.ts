import { describe, expect, it, vi } from "vitest";
import type { DecisionContext } from "@/domain/decision";
import { LocalDecisionProvider } from "@/engines/decision-engine/local-provider";
import { classifyLocalDecisionIntent } from "@/engines/decision-engine/intent-classifier";
import { canonicalSerialize, fingerprintDecisionContext } from "@/engines/decision-engine/fingerprint";
import { JsonProjectRepository } from "@/repositories";
import { buildDecisionContext } from "@/engines/decision-engine/context";

function context(overrides: Partial<DecisionContext> = {}): DecisionContext {
  return {
    projectId: "project-1",
    designId: "design-1",
    workingRevisionId: "revision-1",
    projectVersion: "project-v1",
    placements: [{
      id: "placement-a",
      spaceUnitId: "landscape-1",
      row: 1,
      col: 1,
      rotationDeg: 0,
      locked: false,
      displayCode: "A1",
      footprint: [{ row: 1, col: 1 }]
    }],
    availableSpaceUnits: [{
      id: "landscape-1",
      name: { zh: "景观", en: "Landscape" },
      category: "landscape",
      footprint: { w: 1, h: 1 },
      heightM: 2,
      rotatable: true,
      metrics: { greenRatio: 80 },
      supportedSimulationLayers: ["green-ratio"]
    }],
    selectedPlacementId: "placement-a",
    selectedSpaceUnitId: "landscape-1",
    grid: {
      rows: 4,
      cols: 4,
      cellSizeM: 4,
      surfaceRevision: "surface-1",
      surfaces: Array.from({ length: 16 }, (_, index) => ({
        row: Math.floor(index / 4),
        col: index % 4,
        surface: "ground",
        analysisEnabled: true,
        probeAllowed: true,
        visibilityTraversable: true
      }))
    },
    spatialAnalysisParameters: {
      sunlight: { azimuthDeg: 135, elevationDeg: 42 },
      wind: { directionDeg: 315, referenceSpeed: 4 },
      visibility: { defaultEyeHeightM: 1.6 }
    },
    activeVisibilityProbe: {
      id: "probe-1",
      row: 0,
      col: 0,
      eyeHeightM: 1.6,
      headingDeg: 90,
      horizontalFovDeg: 90,
      maxDistanceM: 20,
      status: "valid"
    },
    allowedOperations: ["add", "move", "rotate", "remove"],
    constraints: { maxPlacedUnits: 20, allowedCellCount: 16, lockedPlacementIds: [] },
    scoringRuleVersion: "rules-v1",
    analysisResults: [{
      layerId: "green-ratio",
      status: "complete",
      formulaVersion: "platform_v2",
      inputFingerprint: "analysis-input-1",
      summary: { min: 0, max: 80, cellCount: 15, overallScore: 70, unit: "%" },
      aggregate: { value: 70, unit: "%", cellCount: 15 },
      cells: Array.from({ length: 16 }, (_, index) => ({ row: Math.floor(index / 4), col: index % 4, value: index === 5 ? 80 : 0 }))
    }],
    ...overrides
  };
}

describe("decision engine", () => {
  it("uses canonical serialization and async SHA-256 consistently", async () => {
    const first = await fingerprintDecisionContext(context());
    const second = await fingerprintDecisionContext({ ...context(), placements: [...context().placements] });
    expect(first).toBe(second);
    expect(canonicalSerialize({ b: 2, a: 1 })).toBe(canonicalSerialize({ a: 1, b: 2 }));
  });

  it("changes fingerprint for every decision-relevant context field", async () => {
    const base = context();
    const changes: Partial<DecisionContext>[] = [
      { selectedPlacementId: undefined },
      { selectedSpaceUnitId: undefined },
      { spatialAnalysisParameters: { ...base.spatialAnalysisParameters, sunlight: { azimuthDeg: 180, elevationDeg: 42 } } },
      { spatialAnalysisParameters: { ...base.spatialAnalysisParameters, wind: { directionDeg: 90, referenceSpeed: 4 } } },
      { activeVisibilityProbe: { ...base.activeVisibilityProbe!, headingDeg: 180 } },
      { allowedOperations: ["add"] },
      { analysisResults: [{ ...base.analysisResults[0], inputFingerprint: "analysis-input-2" }] }
    ];
    const original = await fingerprintDecisionContext(base);
    for (const change of changes) expect(await fingerprintDecisionContext({ ...base, ...change })).not.toBe(original);
  });

  it("does not use request metadata in deterministic proposal content", async () => {
    const provider = new LocalDecisionProvider();
    const make = (requestId: string, requestedAt: string) => provider.generate({
      requestId,
      requestedAt,
      signal: new AbortController().signal,
      input: { context: context(), normalizedRequirement: "提高绿化" }
    });
    const first = await make("request-a", "2026-01-01T00:00:00.000Z");
    const second = await make("request-b", "2027-01-01T00:00:00.000Z");
    expect(first.operations.map((item) => item.operation)).toEqual(second.operations.map((item) => item.operation));
    expect(first.summary).toBe(second.summary);
  });

  it("only generates remove for explicit removal intent", async () => {
    const provider = new LocalDecisionProvider();
    const generic = await provider.generate({ requestId: "1", requestedAt: "now", signal: new AbortController().signal, input: { context: context(), normalizedRequirement: "优化绿化" } });
    expect(generic.operations.some((item) => item.operation.kind === "remove")).toBe(false);
    const explicit = await provider.generate({ requestId: "2", requestedAt: "now", signal: new AbortController().signal, input: { context: context(), normalizedRequirement: "删除 A1" } });
    expect(explicit.operations[0]?.operation.kind).toBe("remove");
  });

  it("routes analysis, explicit operations, green optimization and unknown input without a generic move fallback", async () => {
    expect(classifyLocalDecisionIntent("假设删除 A1，分析日照影响").kind).toBe("analysis");
    expect(classifyLocalDecisionIntent("移动 A1 到中央区域").kind).toBe("move");
    expect(classifyLocalDecisionIntent("提高中央区域绿化").kind).toBe("green-optimize");
    expect(classifyLocalDecisionIntent("让这里更舒服").kind).toBe("clarification");

    const provider = new LocalDecisionProvider();
    const generate = (requirement: string) => provider.generate({
      requestId: requirement,
      requestedAt: "now",
      signal: new AbortController().signal,
      input: { context: context(), normalizedRequirement: requirement }
    });

    const analysis = await generate("检查新增单元对绿化、日照和通行空间的影响");
    expect(analysis.operations).toEqual([]);
    expect(analysis.issues).toEqual([]);
    expect(analysis.rationale).toContain("绿化率");

    const hypotheticalRemoval = await generate("假设删除 A1，分析影响");
    expect(hypotheticalRemoval.operations).toEqual([]);
    expect(hypotheticalRemoval.issues).toEqual([]);

    const unknown = await generate("让这里更舒服");
    expect(unknown.operations).toEqual([]);
    expect(unknown.issues).toEqual(expect.arrayContaining([expect.objectContaining({ kind: "clarification" })]));
    expect(unknown.issues[0]?.message).toContain("提高中央区域绿化");

    const incompleteMove = await generate("移动 A1");
    expect(incompleteMove.operations).toEqual([]);
    expect(incompleteMove.issues).toEqual(expect.arrayContaining([expect.objectContaining({ issueId: "move-destination" })]));

    const move = await generate("移动 A1 到中央区域");
    expect(move.operations[0]?.operation.kind).toBe("move");
    const rotate = await generate("旋转 A1");
    expect(rotate.operations[0]?.operation.kind).toBe("rotate");
    const remove = await generate("删除 A1");
    expect(remove.operations[0]?.operation.kind).toBe("remove");

    const green = await generate("提高中央区域绿化");
    expect(green.operations[0]?.operation.kind).toBe("add");
    expect(green.operations.some((item) => item.operation.kind === "move")).toBe(false);

    const building = { id: "building-1", name: { zh: "教学楼", en: "Teaching building" }, category: "building", footprint: { w: 1, h: 1 }, heightM: 12, rotatable: true, metrics: { greenRatio: 0 }, supportedSimulationLayers: ["sunlight"] };
    const greenWithBuildingSelected = await provider.generate({ requestId: "green-building-selected", requestedAt: "now", signal: new AbortController().signal, input: { context: context({ availableSpaceUnits: [...context().availableSpaceUnits, building], selectedSpaceUnitId: building.id }), normalizedRequirement: "提高中央区域绿化" } });
    const greenOperation = greenWithBuildingSelected.operations[0]?.operation;
    expect(greenOperation?.kind).toBe("add");
    if (greenOperation?.kind === "add") expect(greenOperation.placement.spaceUnitId).toBe("landscape-1");
  });

  it("stops before producing a result when cancelled", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(new LocalDecisionProvider().generate({
      requestId: "cancelled",
      requestedAt: "now",
      signal: controller.signal,
      input: { context: context(), normalizedRequirement: "提高绿化" }
    })).rejects.toMatchObject({ name: "AbortError" });
  });

  it("builds context from real project data and waits for a fingerprint", async () => {
    const project = await new JsonProjectRepository().getProjectOrThrow("dtwin-student-community");
    const result = await buildDecisionContext({ project, placedUnits: [], workingRevisionId: "revision-test" });
    expect(result.context.projectId).toBe(project.id);
    expect(result.context.grid.surfaceRevision).toMatch(/^[0-9a-f]{64}$/);
    expect(result.contextFingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(result.context.spatialAnalysisParameters.visibility.defaultEyeHeightM).toBe(1.6);
  });

  it("fails closed when Web Crypto is unavailable", async () => {
    vi.stubGlobal("crypto", { subtle: undefined });
    await expect(fingerprintDecisionContext(context())).rejects.toThrow("DECISION_FINGERPRINT_UNAVAILABLE");
    vi.unstubAllGlobals();
  });
});
