import { describe, expect, it } from "vitest";
import type { CandidateLayout } from "@/domain/design";
import type { DecisionContext } from "@/domain/decision";
import type { DesignLayout, PlacedSpaceUnit, ProjectSpaceUnitCodeRegistry } from "@/domain/types";
import { parseDecisionProposal } from "@/engines/decision-engine/schema";
import { compareCandidateAnalysis } from "@/engines/decision-engine/candidate-validation";
import { LocalDecisionProvider } from "@/engines/decision-engine/local-provider";
import { generateGroundedDecisionProposal, prepareGroundedDecisionPlanning } from "@/engines/decision-engine/generalized-planner";
import { resolveIntentTarget } from "@/engines/decision-engine/intent-target";
import { canonicalSerialize, sha256Fingerprint } from "@/engines/decision-engine/fingerprint";
import { getAnalysisColorScale } from "@/features/studio/analysis-color-scale";
import { constrainStudioSplit, readStoredWorkspaceLayout, studioWorkspaceLayoutStorageKey } from "@/features/studio/StudioLayout";
import { formatUnitHeight } from "@/features/studio/unit-presentation";
import { resolveProjectSpaceUnitCodes } from "@/engines/placement-code-engine";
import { JsonProjectRepository } from "@/repositories";
import { DESIGN_STORAGE_KEY, LocalStorageDesignRepository } from "@/repositories/local-storage/LocalStorageDesignRepository";
import type { DecisionIntent } from "@/domain/decision-assistant";
import { decisionMetricCatalogFixture } from "./fixtures/decision-context";

function storage(options: { failWrites?: boolean } = {}) {
  const values = new Map<string, string>();
  const result: Storage = {
    get length() { return values.size; },
    clear() { values.clear(); },
    getItem(key) { return values.get(key) ?? null; },
    key(index) { return Array.from(values.keys())[index] ?? null; },
    removeItem(key) { values.delete(key); },
    setItem(key, value) { if (options.failWrites && key === DESIGN_STORAGE_KEY) throw new DOMException("quota", "QuotaExceededError"); values.set(key, value); }
  };
  return result;
}

function layout(overrides: Partial<DesignLayout> = {}): DesignLayout {
  return {
    designId: "design-authority",
    projectId: "project-authority",
    title: "Authority",
    nickname: "Tester",
    placedUnits: [],
    createdAt: "2026-08-08T00:00:00.000Z",
    updatedAt: "2026-08-08T00:00:00.000Z",
    schemaVersion: "0.2.0",
    projectVersion: "project-v1",
    ruleSetVersion: "rules-v1",
    simulationVersion: "simulation-v1",
    ...overrides
  };
}

function placed(id: string, row = 0, col = 0, instanceNumber?: number): PlacedSpaceUnit {
  return { id, spaceUnitId: "landscape", row, col, rotationDeg: 0, instanceNumber };
}

function commitInput(projectId: string, designId: string | undefined, revisionId: string, placedUnits: PlacedSpaceUnit[], expectedRevisionId?: string) {
  return {
    projectId,
    designId,
    expectedRevisionId,
    revision: { id: revisionId, projectId, designId, placedUnits, createdAt: `2026-08-08T00:00:0${revisionId.slice(-1)}.000Z` },
    nextInstanceNumberBySpaceUnitId: { landscape: 1 },
    draftId: designId ?? projectId
  };
}

describe("P2 revised persistence and registry contracts", () => {
  it("keeps Design allocator authoritative while revisions carry only snapshots", () => {
    const repository = new LocalStorageDesignRepository(storage());
    const first = repository.saveDesignWithWorkingRevision(layout({ placedUnits: [placed("first")] }), { projectId: "project-authority", designId: "design-authority", placedUnits: [] });
    expect(first.revision.placedUnits[0]?.instanceNumber).toBe(1);
    expect(repository.getDesignRecord("design-authority")?.nextInstanceNumberBySpaceUnitId.landscape).toBe(2);
    expect(first.revision.instanceNumberSnapshot?.landscape).toBe(2);

    const removed = repository.commitWorkingLayout(commitInput("project-authority", "design-authority", "revision-2", [], first.revision.id));
    expect(removed.nextInstanceNumberBySpaceUnitId.landscape).toBe(2);
    const readded = repository.commitWorkingLayout(commitInput("project-authority", "design-authority", "revision-3", [placed("second", 1, 1, 1)], removed.revision.id));
    expect(readded.revision.placedUnits[0]?.instanceNumber).toBe(2);
    expect(repository.getDesignRecord("design-authority")?.nextInstanceNumberBySpaceUnitId.landscape).toBe(3);
    expect(readded.revision.instanceNumberSnapshot?.landscape).toBe(3);
  });

  it("migrates a draft allocator once and never reuses a removed draft number", () => {
    const repository = new LocalStorageDesignRepository(storage());
    const first = repository.commitWorkingLayout(commitInput("draft-project", undefined, "draft-1", [placed("draft-first")]));
    expect(first.revision.placedUnits[0]?.instanceNumber).toBe(1);
    expect(repository.getDraftInstanceAllocator("draft-project")?.nextInstanceNumberBySpaceUnitId.landscape).toBe(2);
    const removed = repository.commitWorkingLayout(commitInput("draft-project", undefined, "draft-2", [], first.revision.id));
    const readded = repository.commitWorkingLayout(commitInput("draft-project", undefined, "draft-3", [placed("draft-second", 2, 2, 1)], removed.revision.id));
    expect(readded.revision.placedUnits[0]?.instanceNumber).toBe(2);

    const saved = repository.saveDesignWithWorkingRevision(layout({ designId: "saved-draft", projectId: "draft-project", placedUnits: readded.revision.placedUnits }), { projectId: "draft-project", designId: "saved-draft", placedUnits: readded.revision.placedUnits });
    expect(saved.revision.instanceNumberSnapshot?.landscape).toBe(3);
    expect(repository.getDraftInstanceAllocator("draft-project")).toBeUndefined();
    expect(repository.getDesignRecord("saved-draft")?.nextInstanceNumberBySpaceUnitId.landscape).toBe(3);
  });

  it("does not advance cache or storage after an envelope write fails", () => {
    const failOptions = { failWrites: false };
    const failing = storage(failOptions);
    const repository = new LocalStorageDesignRepository(failing);
    const first = repository.commitWorkingLayout(commitInput("atomic-project", undefined, "atomic-1", [placed("atomic-first")]));
    const before = failing.getItem(DESIGN_STORAGE_KEY);
    failOptions.failWrites = true;
    expect(() => repository.commitWorkingLayout(commitInput("atomic-project", undefined, "atomic-2", [], first.revision.id))).toThrow();
    expect(failing.getItem(DESIGN_STORAGE_KEY)).toBe(before);
  });

  it("does not advance the authoritative Design allocator when an add commit fails", () => {
    const failOptions = { failWrites: false };
    const failing = storage(failOptions);
    const repository = new LocalStorageDesignRepository(failing);
    const saved = repository.saveDesignWithWorkingRevision(layout({ placedUnits: [] }), { projectId: "project-authority", designId: "design-authority", placedUnits: [] });
    const allocatorBefore = repository.getDesignRecord("design-authority")?.nextInstanceNumberBySpaceUnitId;
    const envelopeBefore = failing.getItem(DESIGN_STORAGE_KEY);
    failOptions.failWrites = true;

    expect(() => repository.commitWorkingLayout(commitInput("project-authority", "design-authority", "revision-failed", [placed("failed-add")], saved.revision.id))).toThrow();
    expect(failing.getItem(DESIGN_STORAGE_KEY)).toBe(envelopeBefore);
    failOptions.failWrites = false;
    expect(repository.getDesignRecord("design-authority")?.nextInstanceNumberBySpaceUnitId).toEqual(allocatorBefore);
  });

  it("recovers a stale revision snapshot into the Design allocator once", () => {
    const storageValue = storage();
    storageValue.setItem(DESIGN_STORAGE_KEY, JSON.stringify({
      schemaVersion: "1.1.0",
      designs: [{ id: "recovery-design", projectId: "recovery-project", title: "Recovery", nickname: "Tester", currentVersionId: "recovery-version", createdAt: "2026-08-08T00:00:00.000Z", updatedAt: "2026-08-08T00:00:00.000Z", nextInstanceNumberBySpaceUnitId: { landscape: 2 } }],
      versions: [{ id: "recovery-version", designId: "recovery-design", versionNumber: 1, source: "migration", placedUnits: [], createdAt: "2026-08-08T00:00:00.000Z", schemaVersion: "1.1.0", projectVersion: "v1", ruleSetVersion: "r1", simulationVersion: "s1" }],
      workingRevisions: [{ id: "recovery-revision", projectId: "recovery-project", designId: "recovery-design", revisionNumber: 1, placedUnits: [], instanceNumberSnapshot: { landscape: 9 }, createdAt: "2026-08-08T00:00:00.000Z" }],
      candidates: [],
      migration: { attempted: false, migratedCount: 0, skippedCount: 0, issues: [] }
    }));
    const repository = new LocalStorageDesignRepository(storageValue);
    expect(repository.getDesignRecord("recovery-design")?.nextInstanceNumberBySpaceUnitId.landscape).toBe(9);
    expect(repository.getLatestWorkingRevision("recovery-project", "recovery-design")?.instanceNumberSnapshot?.landscape).toBe(9);
    expect(repository.getMigrationDiagnostics().issues.some((issue) => issue.includes("recovery-design"))).toBe(true);
  });

  it("keeps DTwin P-T as an explicit conflict-checked migration and uses generic allocation elsewhere", () => {
    const base: ProjectSpaceUnitCodeRegistry = { projectId: "dtwin-student-community", codeBySpaceUnitId: { first: "A" }, reservedCodes: ["A"] };
    const missing = ["arch-health-sport", "arch-business-catering", "arch-innovation-entrepreneurship", "land-health-sport", "land-business-catering"].map((id) => ({ id }));
    const migrated = resolveProjectSpaceUnitCodes(base, missing);
    expect(migrated.codeBySpaceUnitId["arch-health-sport"]).toBe("P");
    expect(migrated.codeBySpaceUnitId["land-business-catering"]).toBe("T");

    const conflicted = resolveProjectSpaceUnitCodes({ ...base, codeBySpaceUnitId: { ...base.codeBySpaceUnitId, historical: "P" }, reservedCodes: ["A", "P"] }, missing);
    expect(conflicted.codeBySpaceUnitId.historical).toBe("P");
    expect(conflicted.codeBySpaceUnitId["arch-health-sport"]).not.toBe("P");

    const other = resolveProjectSpaceUnitCodes({ projectId: "other-project", codeBySpaceUnitId: {}, reservedCodes: [] }, [{ id: "arch-health-sport" }]);
    expect(other.codeBySpaceUnitId["arch-health-sport"]).toBe("A");
  });
});

describe("P2 revised decision runtime contracts", () => {
  it("uses stable analysis domains and canonical boundary rules", async () => {
    const project = await new JsonProjectRepository().getProjectOrThrow("dtwin-student-community");
    expect(getAnalysisColorScale(project, "green-ratio").domain).toEqual([0, 100]);
    expect(getAnalysisColorScale(project, "wind").domain).toEqual([0, 1]);
    expect(getAnalysisColorScale(project, "sunlight").domain).toEqual([0, 6]);
    expect(getAnalysisColorScale(project, "visibility").stops.map((stop) => stop.label)).toEqual(["blocked", "partial", "visible"]);
    const candidate: CandidateLayout = { id: "domain-candidate", projectId: project.id, title: "Domain", source: "local-demo", baseRevisionId: "domain-revision", operations: [], status: "pending", createdAt: "2026-08-08T00:00:00.000Z", updatedAt: "2026-08-08T00:00:00.000Z" };
    const comparison = await compareCandidateAnalysis({ project, candidate, placedUnits: [], workingRevisionId: "domain-revision" });
    expect(comparison.colorDomains["green-ratio"]).toEqual([0, 100]);
    expect(comparison.deltas.find((item) => item.layerId === "sunlight")?.domain).toEqual([0, 6]);
    expect(canonicalSerialize({ b: 2, a: undefined, c: 1 })).toBe("{\"b\":2,\"c\":1}");
    expect(() => canonicalSerialize([undefined])).toThrow("UNDEFINED_ARRAY_VALUE");
    expect(() => canonicalSerialize(Number.NaN)).toThrow("NON_FINITE_NUMBER");
    const circular: { self?: unknown } = {};
    circular.self = circular;
    expect(() => canonicalSerialize(circular)).toThrow("CIRCULAR_VALUE");
    const digest = await sha256Fingerprint("abc");
    const expected = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonicalSerialize("abc")))), (byte) => byte.toString(16).padStart(2, "0")).join("");
    expect(digest).toBe(expected);
  });

  it("prioritizes a real central target aggregate over the global grid", async () => {
    const surfaces = Array.from({ length: 36 }, (_, index) => ({ row: Math.floor(index / 6), col: index % 6, surface: "ground", analysisEnabled: true, probeAllowed: true, visibilityTraversable: true }));
    const cells = surfaces.map((cell) => ({ ...cell, value: cell.row >= 2 && cell.row <= 3 && cell.col >= 2 && cell.col <= 3 ? 5 : 95 }));
    const context: DecisionContext = {
      projectId: "target-project", designId: "target-design", workingRevisionId: "target-revision", projectVersion: "v1",
      placements: [],
      availableSpaceUnits: [{ id: "landscape", displayCode: "L", name: { zh: "Landscape", en: "Landscape" }, category: "landscape", footprint: { w: 1, h: 1 }, heightM: 2, rotatable: true, metrics: { greenRatio: 1 }, supportedSimulationLayers: ["green-ratio"] }],
      grid: { rows: 6, cols: 6, cellSizeM: 1, surfaceRevision: "surface", surfaces },
      spatialAnalysisParameters: { sunlight: { azimuthDeg: 135, elevationDeg: 42 }, wind: { directionDeg: 315, referenceSpeed: 4 }, visibility: { defaultEyeHeightM: 1.6 } },
      allowedOperations: ["add", "move", "remove", "rotate"], constraints: { maxPlacedUnits: 20, allowedCellCount: 36, lockedPlacementIds: [] }, scoringRuleVersion: "rules", simulationRuleVersion: "simulation-rules", metricCatalogRevision: "c".repeat(64), metricCatalog: decisionMetricCatalogFixture, analysisResults: [{ layerId: "green-ratio", status: "complete", formulaVersion: "v1", inputFingerprint: "input", summary: { overallScore: 80, unit: "%", cellCount: 36 }, aggregate: { value: 80, unit: "%", cellCount: 36 }, cells }]
    };
    const proposal = await new LocalDecisionProvider().generate({ requestId: "r1", requestedAt: "now", signal: new AbortController().signal, input: { context, normalizedRequirement: "提高中央区域绿化" } });
    expect(proposal.intentTargetAggregate?.targetType).toBe("central");
    expect(proposal.intentTargetAggregate?.layers["green-ratio"].cellCount).toBe(4);
    const operation = proposal.operations[0]?.operation;
    expect(operation?.kind).toBe("add");
    if (operation?.kind === "add") expect([[2, 2], [2, 3], [3, 2], [3, 3]]).toContainEqual([operation.placement.row, operation.placement.col]);
  });

  it("uses a deterministic nearest-cell fallback when the geometric middle is empty", () => {
    const context: DecisionContext = {
      projectId: "irregular-project", workingRevisionId: "irregular-revision", projectVersion: "v1", placements: [], availableSpaceUnits: [],
      grid: {
        rows: 5, cols: 5, cellSizeM: 1, surfaceRevision: "surface",
        surfaces: [
          { row: 0, col: 0, surface: "ground", analysisEnabled: true, probeAllowed: true, visibilityTraversable: true },
          { row: 0, col: 4, surface: "ground", analysisEnabled: true, probeAllowed: true, visibilityTraversable: true },
          { row: 2, col: 2, surface: "outside", analysisEnabled: true, probeAllowed: false, visibilityTraversable: false },
          { row: 4, col: 0, surface: "ground", analysisEnabled: true, probeAllowed: true, visibilityTraversable: true },
          { row: 4, col: 4, surface: "ground", analysisEnabled: true, probeAllowed: true, visibilityTraversable: true }
        ]
      },
      spatialAnalysisParameters: { sunlight: { azimuthDeg: 135, elevationDeg: 42 }, wind: { directionDeg: 315, referenceSpeed: 4 }, visibility: { defaultEyeHeightM: 1.6 } },
      allowedOperations: ["add"], constraints: { maxPlacedUnits: 4, allowedCellCount: 4, lockedPlacementIds: [] }, scoringRuleVersion: "rules", simulationRuleVersion: "simulation-rules", metricCatalogRevision: "c".repeat(64), metricCatalog: decisionMetricCatalogFixture, analysisResults: []
    };
    const first = resolveIntentTarget(context, "提高中央区域绿化");
    const second = resolveIntentTarget(context, "提高中央区域绿化");
    expect(first.region?.cells).toEqual([{ row: 0, col: 0 }]);
    expect(second.region?.cells).toEqual(first.region?.cells);
    expect(first.region?.cells).not.toContainEqual({ row: 2, col: 2 });
  });

  it("uses formal display codes for explicit delete and clarifies unknown or locked targets", async () => {
    const base: DecisionContext = {
      projectId: "delete-project", designId: "delete-design", workingRevisionId: "delete-revision", projectVersion: "v1",
      placements: [{ id: "placement-a", spaceUnitId: "unit", row: 0, col: 0, rotationDeg: 0, locked: false, instanceNumber: 3, displayCode: "A3", footprint: [{ row: 0, col: 0 }] }],
      availableSpaceUnits: [{ id: "unit", displayCode: "A", name: { zh: "Unit", en: "Unit" }, category: "landscape", footprint: { w: 1, h: 1 }, heightM: 1, rotatable: true, metrics: { greenRatio: 1 }, supportedSimulationLayers: ["green-ratio"] }],
      grid: { rows: 3, cols: 3, cellSizeM: 1, surfaceRevision: "surface", surfaces: Array.from({ length: 9 }, (_, index) => ({ row: Math.floor(index / 3), col: index % 3, surface: "ground", analysisEnabled: true, probeAllowed: true, visibilityTraversable: true })) },
      spatialAnalysisParameters: { sunlight: { azimuthDeg: 135, elevationDeg: 42 }, wind: { directionDeg: 315, referenceSpeed: 4 }, visibility: { defaultEyeHeightM: 1.6 } },
      allowedOperations: ["remove", "add", "move", "rotate"], constraints: { maxPlacedUnits: 10, allowedCellCount: 9, lockedPlacementIds: [] }, scoringRuleVersion: "rules", simulationRuleVersion: "simulation-rules", metricCatalogRevision: "c".repeat(64), metricCatalog: decisionMetricCatalogFixture, analysisResults: []
    };
    const provider = new LocalDecisionProvider();
    const generate = (context: DecisionContext, requirement: string) => provider.generate({ requestId: requirement, requestedAt: "now", signal: new AbortController().signal, input: { context, normalizedRequirement: requirement } });
    expect((await generate(base, "删除A3")).operations[0]?.operation.kind).toBe("remove");
    const move = (await generate(base, "移动A3到中央区域")).operations[0]?.operation;
    expect(move?.kind).toBe("move");
    if (move?.kind === "move") expect(move.before.id).toBe("placement-a");
    const rotate = (await generate(base, "旋转A3")).operations[0]?.operation;
    expect(rotate?.kind).toBe("rotate");
    if (rotate?.kind === "rotate") expect(rotate.before.id).toBe("placement-a");
    const unknown = await generate(base, "删除Z9");
    expect(unknown.operations).toHaveLength(0);
    expect(unknown.unresolvedConstraints.length).toBeGreaterThan(0);
    const locked = await generate({ ...base, placements: [{ ...base.placements[0], locked: true }] }, "删除A3");
    expect(locked.operations).toHaveLength(0);
    expect(locked.unresolvedConstraints.length).toBeGreaterThan(0);
  });

  it("builds rotate proposals with the same center-preserving geometry as formal layout edits", async () => {
    const context: DecisionContext = {
      projectId: "rotate-project", workingRevisionId: "rotate-revision", projectVersion: "v1",
      placements: [{ id: "placement-a", spaceUnitId: "unit", row: 1, col: 1, rotationDeg: 0, locked: false, instanceNumber: 3, displayCode: "A3", footprint: [{ row: 1, col: 1 }, { row: 1, col: 2 }] }],
      availableSpaceUnits: [{ id: "unit", displayCode: "A", name: { zh: "Unit", en: "Unit" }, category: "building", footprint: { w: 2, h: 1 }, heightM: 1, rotatable: true, metrics: {}, supportedSimulationLayers: [] }],
      grid: { rows: 5, cols: 5, cellSizeM: 1, surfaceRevision: "surface", surfaces: Array.from({ length: 25 }, (_, index) => ({ row: Math.floor(index / 5), col: index % 5, surface: "ground", analysisEnabled: true, probeAllowed: true, visibilityTraversable: true })) },
      spatialAnalysisParameters: { sunlight: { azimuthDeg: 135, elevationDeg: 42 }, wind: { directionDeg: 315, referenceSpeed: 4 }, visibility: { defaultEyeHeightM: 1.6 } },
      allowedOperations: ["rotate"], constraints: { maxPlacedUnits: 10, allowedCellCount: 25, lockedPlacementIds: [] }, scoringRuleVersion: "rules", simulationRuleVersion: "simulation-rules", metricCatalogRevision: "c".repeat(64), metricCatalog: decisionMetricCatalogFixture, analysisResults: []
    };
    const proposal = await new LocalDecisionProvider().generate({ requestId: "rotate", requestedAt: "now", signal: new AbortController().signal, input: { context, normalizedRequirement: "旋转A3" } });
    const operation = proposal.operations[0]?.operation;
    expect(operation?.kind).toBe("rotate");
    if (operation?.kind === "rotate") {
      expect(operation.after).toMatchObject({ row: 1, col: 2, rotationDeg: 90 });
    }
    const blocked = await new LocalDecisionProvider().generate({
      requestId: "rotate-blocked",
      requestedAt: "now",
      signal: new AbortController().signal,
      input: { context, normalizedRequirement: "旋转A3" },
      evaluateCandidate: async () => ({ valid: false, globalDeltas: {}, targetDeltas: {} })
    });
    expect(blocked.operations).toHaveLength(0);
    expect(blocked.issues).toEqual(expect.arrayContaining([expect.objectContaining({ issueId: "rotate-invalid-placement", kind: "constraint" })]));
  });

  it("rejects formal instance numbers in provider add proposals", async () => {
    const project = await new JsonProjectRepository().getProjectOrThrow("dtwin-student-community");
    const context: DecisionContext = {
      projectId: project.id, workingRevisionId: "schema-revision", projectVersion: project.projectVersion, placements: [], availableSpaceUnits: [{ id: "landscape", name: { zh: "Landscape", en: "Landscape" }, category: "landscape", footprint: { w: 1, h: 1 }, heightM: 1, rotatable: true, metrics: { greenRatio: 1 }, supportedSimulationLayers: ["green-ratio"] }], grid: { rows: 2, cols: 2, cellSizeM: 1, surfaceRevision: "surface", surfaces: Array.from({ length: 4 }, (_, index) => ({ row: Math.floor(index / 2), col: index % 2, surface: "ground", analysisEnabled: true, probeAllowed: true, visibilityTraversable: true })) }, spatialAnalysisParameters: { sunlight: { azimuthDeg: 135, elevationDeg: 42 }, wind: { directionDeg: 315, referenceSpeed: 4 }, visibility: { defaultEyeHeightM: 1.6 } }, allowedOperations: ["add"], constraints: { maxPlacedUnits: 4, allowedCellCount: 4, lockedPlacementIds: [] }, scoringRuleVersion: "rules", simulationRuleVersion: "simulation-rules", metricCatalogRevision: "c".repeat(64), metricCatalog: decisionMetricCatalogFixture, analysisResults: []
    };
    const proposal = await new LocalDecisionProvider().generate({ requestId: "schema", requestedAt: "now", signal: new AbortController().signal, input: { context, normalizedRequirement: "提高绿化" } });
    const invalid = structuredClone(proposal);
    const operation = invalid.operations[0]?.operation;
    if (operation?.kind !== "add") throw new Error("Expected add proposal");
    operation.placement.instanceNumber = 99;
    expect(() => parseDecisionProposal(invalid)).toThrow("formal instance numbers");
  });
});

describe("P2 revised Studio preference contract", () => {
  it("formats absent height without exposing an undefined unit", () => {
    expect(formatUnitHeight(undefined, "zh")).toBe("不适用");
    expect(formatUnitHeight(undefined, "en")).toBe("N/A");
  });

  it("migrates old ratios to a compact score, primary assistant and collapsed versions layout", () => {
    const values: Record<string, string> = { [studioWorkspaceLayoutStorageKey("p2")]: JSON.stringify({ rightOrder: ["versions", "score", "assistant"], rightCollapsedModules: { score: true }, rightRatios: { score: 42, assistant: 33, versions: 25 } }) };
    const previous = globalThis.window;
    Object.defineProperty(globalThis, "window", { configurable: true, value: { localStorage: { getItem: (key: string) => values[key] ?? null } } });
    const layout = readStoredWorkspaceLayout("p2");
    expect(layout.rightOrder).toEqual(["versions", "score", "assistant"]);
    expect(layout.scoreAssistantSplit).toBeUndefined();
    expect(layout.rightCollapsedModules.score).toBe(true);
    expect(layout.rightCollapsedModules.versions).toBe(true);
    Object.defineProperty(globalThis, "window", { configurable: true, value: previous });
  });

  it("keeps normalized splitter preferences while dynamically protecting both expanded panes", () => {
    expect(constrainStudioSplit(20, 812)).toBe(20);
    expect(constrainStudioSplit(5, 812)).toBeCloseTo(20, 0);
    expect(constrainStudioSplit(90, 812)).toBeCloseTo(80, 0);
    expect(constrainStudioSplit(20, 332)).toBe(50);

    const values: Record<string, string> = { [studioWorkspaceLayoutStorageKey("split")]: JSON.stringify({ layoutVersion: 2, leftSplit: 82, scoreAssistantSplit: 68 }) };
    const previous = globalThis.window;
    Object.defineProperty(globalThis, "window", { configurable: true, value: { localStorage: { getItem: (key: string) => values[key] ?? null } } });
    const layout = readStoredWorkspaceLayout("split");
    expect(layout.leftSplit).toBe(82);
    expect(layout.scoreAssistantSplit).toBe(68);
    Object.defineProperty(globalThis, "window", { configurable: true, value: previous });
  });

  it("anchors region-scoped rotations to units in or near the requested region, excluding distant ones", async () => {
    const surfaces = Array.from({ length: 13 * 18 }, (_, index) => ({ row: Math.floor(index / 18), col: index % 18, surface: "ground", analysisEnabled: true, probeAllowed: true, visibilityTraversable: true }));
    const context: DecisionContext = {
      projectId: "region-rotate-project", designId: "region-rotate-design", workingRevisionId: "region-rotate-revision", projectVersion: "v1",
      placements: [
        { id: "placement-inside", spaceUnitId: "unit", row: 12, col: 0, rotationDeg: 0, locked: false, instanceNumber: 1, displayCode: "A1", footprint: [{ row: 12, col: 0 }] },
        { id: "placement-outside", spaceUnitId: "unit", row: 0, col: 17, rotationDeg: 0, locked: false, instanceNumber: 2, displayCode: "A2", footprint: [{ row: 0, col: 17 }] }
      ],
      availableSpaceUnits: [{ id: "unit", displayCode: "A", name: { zh: "单元", en: "Unit" }, category: "building", footprint: { w: 1, h: 1 }, heightM: 1, rotatable: true, metrics: { greenRatio: 0.3 }, supportedSimulationLayers: ["green-ratio"] }],
      grid: { rows: 13, cols: 18, cellSizeM: 1, surfaceRevision: "surface", surfaces },
      targetRegions: [{ id: "southwest", name: { zh: "西南区域", en: "Southwest" }, aliases: ["西南"], source: "project", cells: [{ row: 12, col: 0 }, { row: 12, col: 1 }] }],
      spatialAnalysisParameters: { sunlight: { azimuthDeg: 135, elevationDeg: 42 }, wind: { directionDeg: 315, referenceSpeed: 4 }, visibility: { defaultEyeHeightM: 1.6 } },
      allowedOperations: ["rotate"], constraints: { maxPlacedUnits: 10, allowedCellCount: 13 * 18, lockedPlacementIds: [] }, scoringRuleVersion: "rules", simulationRuleVersion: "simulation-rules", metricCatalogRevision: "c".repeat(64),
      metricCatalog: [{
        metricId: "green-ratio", businessName: { zh: "绿化率", en: "Green ratio" }, aliases: ["绿化率", "绿化"],
        metricKind: "analysis", valueBasis: "analysis", objectiveKind: "maximize", unit: "%", domain: [0, 100],
        dependencies: [], planningSupport: "actionable",
        operationSensitivity: { rotate: "direct", move: "region-dependent", add: "direct", remove: "direct" },
        current: { analysisValue: 70 }
      }],
      analysisResults: []
    };
    const intent: DecisionIntent = {
      mode: "optimize",
      goals: [{ metricId: "green-ratio", direction: "increase", priority: "primary", regionId: "southwest" }],
      regionIds: ["southwest"],
      referencedDisplayCodes: [],
      protectedDisplayCodes: [],
      forbiddenOperations: ["add", "move", "remove"],
      preferredOperations: ["rotate"],
      spaceUnitReferences: []
    };
    const preparation = await prepareGroundedDecisionPlanning({ intent, context, sourceRequirement: "改善西南区域绿化" });
    const proposal = await generateGroundedDecisionProposal({
      request: {
        requestId: "region-rotate", requestedAt: "now", signal: new AbortController().signal,
        input: { context, normalizedRequirement: "改善西南区域绿化" },
        evaluatePlan: async () => ({ valid: true, globalDeltas: {}, targetDeltas: { "green-ratio": 3 }, scoreDeltas: { "green-ratio": 2, overall: 0.5 }, metricObservations: {} })
      },
      intent,
      sourceRequirement: "改善西南区域绿化",
      preparation
    });
    expect(proposal.candidateOptions?.length ?? 0).toBeGreaterThan(0);
    for (const proposed of proposal.operations ?? []) {
      expect(proposed.operation.kind).toBe("rotate");
      if (proposed.operation.kind === "rotate") expect(proposed.operation.before.id).toBe("placement-inside");
    }
  });

  it("searches the full canvas and finds the best cell even at the end of the enumeration order", async () => {
    const surfaces = Array.from({ length: 25 }, (_, index) => ({ row: Math.floor(index / 5), col: index % 5, surface: "ground", analysisEnabled: true, probeAllowed: true, visibilityTraversable: true }));
    const context: DecisionContext = {
      projectId: "full-search-project", designId: "full-search-design", workingRevisionId: "full-search-revision", projectVersion: "v1",
      placements: [{ id: "placement-source", spaceUnitId: "unit", row: 0, col: 0, rotationDeg: 0, locked: false, instanceNumber: 1, displayCode: "A1", footprint: [{ row: 0, col: 0 }] }],
      availableSpaceUnits: [{ id: "unit", displayCode: "A", name: { zh: "单元", en: "Unit" }, category: "building", footprint: { w: 1, h: 1 }, heightM: 1, rotatable: false, metrics: { greenRatio: 0.3 }, supportedSimulationLayers: ["green-ratio"] }],
      grid: { rows: 5, cols: 5, cellSizeM: 1, surfaceRevision: "surface", surfaces },
      spatialAnalysisParameters: { sunlight: { azimuthDeg: 135, elevationDeg: 42 }, wind: { directionDeg: 315, referenceSpeed: 4 }, visibility: { defaultEyeHeightM: 1.6 } },
      allowedOperations: ["move"], constraints: { maxPlacedUnits: 10, allowedCellCount: 25, lockedPlacementIds: [] }, scoringRuleVersion: "rules", simulationRuleVersion: "simulation-rules", metricCatalogRevision: "c".repeat(64),
      metricCatalog: [{
        metricId: "green-ratio", businessName: { zh: "绿化率", en: "Green ratio" }, aliases: ["绿化率", "绿化"],
        metricKind: "analysis", valueBasis: "analysis", objectiveKind: "maximize", unit: "%", domain: [0, 100],
        dependencies: [], planningSupport: "actionable",
        operationSensitivity: { move: "region-dependent", add: "direct", rotate: "direct", remove: "direct" },
        current: { analysisValue: 70 }
      }],
      analysisResults: []
    };
    const intent: DecisionIntent = {
      mode: "optimize",
      goals: [{ metricId: "green-ratio", direction: "increase", priority: "primary" }],
      regionIds: [],
      referencedDisplayCodes: [],
      protectedDisplayCodes: [],
      forbiddenOperations: ["add", "remove", "rotate"],
      preferredOperations: ["move"],
      spaceUnitReferences: []
    };
    const preparation = await prepareGroundedDecisionPlanning({ intent, context, sourceRequirement: "改善绿化" });
    const proposal = await generateGroundedDecisionProposal({
      request: {
        requestId: "full-search", requestedAt: "now", signal: new AbortController().signal,
        input: { context, normalizedRequirement: "改善绿化" },
        evaluatePlan: async (operations) => {
          const move = operations[0];
          const target = move?.kind === "move" && move.after.row === 4 && move.after.col === 4;
          return {
            valid: true,
            globalDeltas: { "green-ratio": target ? 10 : -5 },
            targetDeltas: {},
            scoreDeltas: { overall: target ? 1 : -5 },
            metricObservations: {}
          };
        }
      },
      intent,
      sourceRequirement: "改善绿化",
      preparation
    });
    expect(proposal.candidateOptions?.length ?? 0).toBeGreaterThan(0);
    const recommended = proposal.candidateOptions?.[0];
    const recommendedOperation = proposal.operations?.find((item) => recommended?.operationIds.includes(item.operation.id))?.operation;
    expect(recommendedOperation?.kind).toBe("move");
    if (recommendedOperation?.kind === "move") {
      expect(recommendedOperation.after.row).toBe(4);
      expect(recommendedOperation.after.col).toBe(4);
    }
  });

  it("biases region-less requests toward the data-driven weak band and says so", async () => {
    const surfaces = Array.from({ length: 25 }, (_, index) => ({ row: Math.floor(index / 5), col: index % 5, surface: "ground", analysisEnabled: true, probeAllowed: true, visibilityTraversable: true }));
    // East columns (col >= 3) hold the weakest green-ratio values, so the
    // data-driven selector must prefer the east band when no region is named.
    const analysisCells = Array.from({ length: 25 }, (_, index) => {
      const row = Math.floor(index / 5);
      const col = index % 5;
      return { row, col, value: col >= 3 ? 0 : 80 };
    });
    const context: DecisionContext = {
      projectId: "weak-region-project", designId: "weak-region-design", workingRevisionId: "weak-region-revision", projectVersion: "v1",
      placements: [{ id: "placement-source", spaceUnitId: "unit", row: 0, col: 0, rotationDeg: 0, locked: false, instanceNumber: 1, displayCode: "A1", footprint: [{ row: 0, col: 0 }] }],
      availableSpaceUnits: [{ id: "unit", displayCode: "A", name: { zh: "单元", en: "Unit" }, category: "building", footprint: { w: 1, h: 1 }, heightM: 1, rotatable: false, metrics: { greenRatio: 0.3 }, supportedSimulationLayers: ["green-ratio"] }],
      grid: { rows: 5, cols: 5, cellSizeM: 1, surfaceRevision: "surface", surfaces },
      spatialAnalysisParameters: { sunlight: { azimuthDeg: 135, elevationDeg: 42 }, wind: { directionDeg: 315, referenceSpeed: 4 }, visibility: { defaultEyeHeightM: 1.6 } },
      allowedOperations: ["add", "move"], constraints: { maxPlacedUnits: 10, allowedCellCount: 25, lockedPlacementIds: [] }, scoringRuleVersion: "rules", simulationRuleVersion: "simulation-rules", metricCatalogRevision: "d".repeat(64),
      metricCatalog: [{
        metricId: "green-ratio", businessName: { zh: "绿化率", en: "Green ratio" }, aliases: ["绿化率", "绿化"],
        metricKind: "analysis", valueBasis: "analysis", objectiveKind: "maximize", unit: "%", domain: [0, 100],
        dependencies: [], planningSupport: "actionable",
        operationSensitivity: { move: "region-dependent", add: "direct", rotate: "direct", remove: "direct" },
        current: { analysisValue: 70 }
      }],
      analysisResults: [{
        layerId: "green-ratio", status: "complete", formulaVersion: "platform_v2", inputFingerprint: "weak-region-analysis",
        summary: { min: 0, max: 80, cellCount: 25, overallScore: 70, unit: "%" },
        aggregate: { value: 48, unit: "%", cellCount: 25 },
        cells: analysisCells
      }]
    };
    const intent: DecisionIntent = {
      mode: "optimize",
      goals: [{ metricId: "green-ratio", direction: "increase", priority: "primary" }],
      regionIds: [],
      referencedDisplayCodes: [],
      protectedDisplayCodes: [],
      forbiddenOperations: ["rotate", "remove"],
      preferredOperations: ["add", "move"],
      spaceUnitReferences: []
    };
    const preparation = await prepareGroundedDecisionPlanning({ intent, context, sourceRequirement: "改善绿化" });
    const proposal = await generateGroundedDecisionProposal({
      request: {
        requestId: "weak-region", requestedAt: "now", signal: new AbortController().signal,
        input: { context, normalizedRequirement: "改善绿化" },
        // Only candidates landing in the weak east band genuinely improve the
        // metric; without the data-driven bias the row-major evaluation budget
        // is spent on invalid candidates before the band is ever reached.
        evaluatePlan: async (operations) => {
          const operation = operations[0];
          const col = operation?.kind === "move" ? operation.after.col : operation?.kind === "add" ? operation.placement.col : undefined;
          if (typeof col !== "number" || col < 3) return { valid: false, globalDeltas: { "green-ratio": null }, targetDeltas: {}, scoreDeltas: { "green-ratio": null, overall: null }, metricObservations: {} };
          return { valid: true, globalDeltas: { "green-ratio": 10 }, targetDeltas: {}, scoreDeltas: { "green-ratio": 2, overall: 1 }, metricObservations: {} };
        }
      },
      intent,
      sourceRequirement: "改善绿化",
      preparation
    });
    expect(proposal.summary).toContain("优先考察东侧");
    expect(proposal.intentTargetAggregate?.label).toBe("东侧");
    expect(proposal.candidateOptions?.length ?? 0).toBeGreaterThan(0);
    const recommended = proposal.candidateOptions?.[0];
    const recommendedOperation = proposal.operations?.find((item) => recommended?.operationIds.includes(item.operation.id))?.operation;
    const recommendedCol = recommendedOperation?.kind === "move" ? recommendedOperation.after.col : recommendedOperation?.kind === "add" ? recommendedOperation.placement.col : -1;
    expect(recommendedCol).toBeGreaterThanOrEqual(3);
  });

  it("spreads options across a named region instead of clustering in one corner", async () => {
    const surfaces = Array.from({ length: 25 }, (_, index) => ({ row: Math.floor(index / 5), col: index % 5, surface: "ground", analysisEnabled: true, probeAllowed: true, visibilityTraversable: true }));
    const context: DecisionContext = {
      projectId: "spread-project", designId: "spread-design", workingRevisionId: "spread-revision", projectVersion: "v1",
      placements: [{ id: "placement-source", spaceUnitId: "unit", row: 0, col: 0, rotationDeg: 0, locked: false, instanceNumber: 1, displayCode: "A1", footprint: [{ row: 0, col: 0 }] }],
      availableSpaceUnits: [{ id: "unit", displayCode: "A", name: { zh: "单元", en: "Unit" }, category: "building", footprint: { w: 1, h: 1 }, heightM: 1, rotatable: false, metrics: { greenRatio: 0.3 }, supportedSimulationLayers: ["green-ratio"] }],
      grid: { rows: 5, cols: 5, cellSizeM: 1, surfaceRevision: "surface", surfaces },
      spatialAnalysisParameters: { sunlight: { azimuthDeg: 135, elevationDeg: 42 }, wind: { directionDeg: 315, referenceSpeed: 4 }, visibility: { defaultEyeHeightM: 1.6 } },
      allowedOperations: ["add", "move"], constraints: { maxPlacedUnits: 10, allowedCellCount: 25, lockedPlacementIds: [] }, scoringRuleVersion: "rules", simulationRuleVersion: "simulation-rules", metricCatalogRevision: "d".repeat(64),
      metricCatalog: [{
        metricId: "green-ratio", businessName: { zh: "绿化率", en: "Green ratio" }, aliases: ["绿化率", "绿化"],
        metricKind: "analysis", valueBasis: "analysis", objectiveKind: "maximize", unit: "%", domain: [0, 100],
        dependencies: [], planningSupport: "actionable",
        operationSensitivity: { move: "region-dependent", add: "direct", rotate: "direct", remove: "direct" },
        current: { analysisValue: 70 }
      }],
      analysisResults: []
    };
    const intent: DecisionIntent = {
      mode: "optimize",
      goals: [{ metricId: "green-ratio", direction: "increase", priority: "primary", regionId: "east" }],
      regionIds: ["east"],
      referencedDisplayCodes: [],
      protectedDisplayCodes: [],
      forbiddenOperations: ["rotate", "remove"],
      preferredOperations: ["add", "move"],
      spaceUnitReferences: []
    };
    const preparation = await prepareGroundedDecisionPlanning({ intent, context, sourceRequirement: "提高东侧区域绿化" });
    const proposal = await generateGroundedDecisionProposal({
      request: {
        requestId: "spread", requestedAt: "now", signal: new AbortController().signal,
        input: { context, normalizedRequirement: "提高东侧区域绿化" },
        // Every east-band cell is equally good, so without spatial spreading
        // the top three options would all sit in the top-right 2x2 corner.
        evaluatePlan: async (operations) => {
          const operation = operations[0];
          const col = operation?.kind === "move" ? operation.after.col : operation?.kind === "add" ? operation.placement.col : undefined;
          if (typeof col !== "number" || col < 3) return { valid: false, globalDeltas: { "green-ratio": null }, targetDeltas: {}, scoreDeltas: { "green-ratio": null, overall: null }, metricObservations: {} };
          return { valid: true, globalDeltas: { "green-ratio": 10 }, targetDeltas: {}, scoreDeltas: { "green-ratio": 2, overall: 1 }, metricObservations: {} };
        }
      },
      intent,
      sourceRequirement: "提高东侧区域绿化",
      preparation
    });
    expect(proposal.candidateOptions?.length ?? 0).toBe(3);
    const destinations = proposal.operations.map((proposed) => {
      const operation = proposed.operation;
      if (operation.kind === "add") return { row: operation.placement.row, col: operation.placement.col };
      if (operation.kind === "move") return { row: operation.after.row, col: operation.after.col };
      return { row: -1, col: -1 };
    });
    expect(destinations).toHaveLength(3);
    // Options must not cluster into one 2x2 corner: at least one pair has to
    // be far apart and the group must span >= 2 rows or columns. (The old
    // behavior filled the top-right 2x2 corner: (0,3),(0,4),(1,3).)
    const rowSpan = Math.max(...destinations.map((cell) => cell.row)) - Math.min(...destinations.map((cell) => cell.row));
    const colSpan = Math.max(...destinations.map((cell) => cell.col)) - Math.min(...destinations.map((cell) => cell.col));
    expect(Math.max(rowSpan, colSpan)).toBeGreaterThanOrEqual(2);
    const pairs = destinations.flatMap((left) => destinations.filter((right) => left !== right).map((right) => ({ left, right })));
    expect(pairs.some(({ left, right }) => Math.abs(left.row - right.row) + Math.abs(left.col - right.col) >= 2)).toBe(true);
  });

  it("offers tradeoff plans with explicit cost disclosure when nothing improves the goal safely", async () => {
    const surfaces = Array.from({ length: 25 }, (_, index) => ({ row: Math.floor(index / 5), col: index % 5, surface: "ground", analysisEnabled: true, probeAllowed: true, visibilityTraversable: true }));
    const build = (): DecisionContext => ({
      projectId: "tradeoff-project", designId: "tradeoff-design", workingRevisionId: "tradeoff-revision", projectVersion: "v1",
      placements: [{ id: "placement-source", spaceUnitId: "unit", row: 0, col: 0, rotationDeg: 0, locked: false, instanceNumber: 1, displayCode: "A1", footprint: [{ row: 0, col: 0 }] }],
      availableSpaceUnits: [{ id: "unit", displayCode: "A", name: { zh: "单元", en: "Unit" }, category: "building", footprint: { w: 1, h: 1 }, heightM: 1, rotatable: false, metrics: { greenRatio: 0.3 }, supportedSimulationLayers: ["green-ratio"] }],
      grid: { rows: 5, cols: 5, cellSizeM: 1, surfaceRevision: "surface", surfaces },
      spatialAnalysisParameters: { sunlight: { azimuthDeg: 135, elevationDeg: 42 }, wind: { directionDeg: 315, referenceSpeed: 4 }, visibility: { defaultEyeHeightM: 1.6 } },
      allowedOperations: ["add", "move"] as DecisionContext["allowedOperations"], constraints: { maxPlacedUnits: 10, allowedCellCount: 25, lockedPlacementIds: [] }, scoringRuleVersion: "rules", simulationRuleVersion: "simulation-rules", metricCatalogRevision: "d".repeat(64),
      metricCatalog: [{
        metricId: "green-ratio", businessName: { zh: "绿化率", en: "Green ratio" }, aliases: ["绿化率", "绿化"],
        metricKind: "analysis", valueBasis: "analysis", objectiveKind: "maximize", unit: "%", domain: [0, 100],
        dependencies: [], planningSupport: "actionable",
        operationSensitivity: { move: "region-dependent", add: "direct", rotate: "direct", remove: "direct" },
        current: { analysisValue: 70 }
      }],
      analysisResults: []
    });
    const intent: DecisionIntent = {
      mode: "optimize",
      goals: [{ metricId: "green-ratio", direction: "increase", priority: "primary" }],
      regionIds: [],
      referencedDisplayCodes: [],
      protectedDisplayCodes: [],
      forbiddenOperations: ["rotate", "remove"],
      preferredOperations: ["add", "move"],
      spaceUnitReferences: []
    };
    const tradeoffContext: DecisionContext = build();
    const tradeoffPreparation = await prepareGroundedDecisionPlanning({ intent, context: tradeoffContext, sourceRequirement: "整体提升绿化" });
    const tradeoffProposal = await generateGroundedDecisionProposal({
      request: {
        requestId: "tradeoff", requestedAt: "now", signal: new AbortController().signal,
        input: { context: tradeoffContext, normalizedRequirement: "整体提升绿化" },
        // Every candidate improves the primary goal but drops the overall
        // score beyond the safety margin.
        evaluatePlan: async () => ({ valid: true, globalDeltas: { "green-ratio": 10 }, targetDeltas: {}, scoreDeltas: { "green-ratio": 2, overall: -10 }, metricObservations: {} })
      },
      intent,
      sourceRequirement: "整体提升绿化",
      preparation: tradeoffPreparation
    });
    expect(tradeoffProposal.candidateOptions?.length ?? 0).toBeGreaterThan(0);
    expect(tradeoffProposal.summary).toContain("权衡");
    expect(tradeoffProposal.summary).toContain("接受");
    expect(tradeoffProposal.candidateOptions?.[0]?.summary).toContain("代价");
    expect(tradeoffProposal.candidateOptions?.[0]?.summary).toContain("-10");

    const failedContext: DecisionContext = build();
    const failedPreparation = await prepareGroundedDecisionPlanning({ intent, context: failedContext, sourceRequirement: "整体提升绿化" });
    const failedProposal = await generateGroundedDecisionProposal({
      request: {
        requestId: "tradeoff-failed", requestedAt: "now", signal: new AbortController().signal,
        input: { context: failedContext, normalizedRequirement: "整体提升绿化" },
        // Nothing improves the primary goal at all: no safe tier, no tradeoff
        // tier, so the zero-option message stays.
        evaluatePlan: async () => ({ valid: true, globalDeltas: { "green-ratio": -5 }, targetDeltas: {}, scoreDeltas: { "green-ratio": -1, overall: -10 }, metricObservations: {} })
      },
      intent,
      sourceRequirement: "整体提升绿化",
      preparation: failedPreparation
    });
    expect(failedProposal.candidateOptions?.length ?? 0).toBe(0);
    expect(failedProposal.issues.some((issue) => issue.issueId === "no-goal-satisfying-option")).toBe(true);
  });

  it("allows region goals to move units out of the region when that improves it", async () => {
    // Mirrors the real scenario "提高中央区域视觉通透性": the improvement
    // comes from moving a building OUT of the region, which the old
    // destination-only move filter never considered.
    const surfaces = Array.from({ length: 25 }, (_, index) => ({ row: Math.floor(index / 5), col: index % 5, surface: "ground", analysisEnabled: true, probeAllowed: true, visibilityTraversable: true }));
    const context: DecisionContext = {
      projectId: "move-out-project", designId: "move-out-design", workingRevisionId: "move-out-revision", projectVersion: "v1",
      placements: [{ id: "placement-inside", spaceUnitId: "unit", row: 2, col: 2, rotationDeg: 0, locked: false, instanceNumber: 1, displayCode: "A1", footprint: [{ row: 2, col: 2 }] }],
      availableSpaceUnits: [{ id: "unit", displayCode: "A", name: { zh: "单元", en: "Unit" }, category: "building", footprint: { w: 1, h: 1 }, heightM: 1, rotatable: false, metrics: { greenRatio: 0.3 }, supportedSimulationLayers: ["green-ratio"] }],
      grid: { rows: 5, cols: 5, cellSizeM: 1, surfaceRevision: "surface", surfaces },
      targetRegions: [{ id: "central-zone", name: { zh: "中央区域", en: "Central" }, aliases: ["中央"], source: "project", cells: [{ row: 2, col: 2 }] }],
      spatialAnalysisParameters: { sunlight: { azimuthDeg: 135, elevationDeg: 42 }, wind: { directionDeg: 315, referenceSpeed: 4 }, visibility: { defaultEyeHeightM: 1.6 } },
      allowedOperations: ["move"], constraints: { maxPlacedUnits: 10, allowedCellCount: 25, lockedPlacementIds: [] }, scoringRuleVersion: "rules", simulationRuleVersion: "simulation-rules", metricCatalogRevision: "d".repeat(64),
      metricCatalog: [{
        metricId: "visual-permeability", businessName: { zh: "视觉通透性", en: "Visual permeability" }, aliases: ["视觉通透性", "通透性"],
        metricKind: "indicator", valueBasis: "raw", objectiveKind: "maximize", unit: "ratio", domain: [0, 1],
        dependencies: [], planningSupport: "actionable",
        operationSensitivity: { move: "direct", add: "direct", rotate: "direct", remove: "direct" },
        current: { score: 30, rawValue: 0.3 }
      }],
      analysisResults: []
    };
    const intent: DecisionIntent = {
      mode: "optimize",
      goals: [{ metricId: "visual-permeability", direction: "increase", priority: "primary", regionId: "central-zone" }],
      regionIds: ["central-zone"],
      referencedDisplayCodes: [],
      protectedDisplayCodes: [],
      forbiddenOperations: ["add", "rotate", "remove"],
      preferredOperations: ["move"],
      spaceUnitReferences: []
    };
    const preparation = await prepareGroundedDecisionPlanning({ intent, context, sourceRequirement: "提高中央区域视觉通透性" });
    const proposal = await generateGroundedDecisionProposal({
      request: {
        requestId: "move-out", requestedAt: "now", signal: new AbortController().signal,
        input: { context, normalizedRequirement: "提高中央区域视觉通透性" },
        // Only moving the unit OUT of the region improves the region's metric.
        evaluatePlan: async (operations) => {
          const operation = operations[0];
          if (operation?.kind !== "move") return { valid: true, globalDeltas: { "visual-permeability": -0.1 }, targetDeltas: {}, scoreDeltas: { overall: -1 }, metricObservations: {} };
          const leaves = operation.after.row !== 2 || operation.after.col !== 2;
          if (!leaves) return { valid: true, globalDeltas: { "visual-permeability": -0.1 }, targetDeltas: {}, scoreDeltas: { overall: -1 }, metricObservations: {} };
          return { valid: true, globalDeltas: { "visual-permeability": 0.2 }, targetDeltas: {}, scoreDeltas: { overall: 1 }, metricObservations: {} };
        }
      },
      intent,
      sourceRequirement: "提高中央区域视觉通透性",
      preparation
    });
    expect(proposal.candidateOptions?.length ?? 0).toBeGreaterThan(0);
    expect(proposal.operations.every((proposed) => proposed.operation.kind === "move")).toBe(true);
    const moves = proposal.operations.filter((proposed) => proposed.operation.kind === "move");
    expect(moves.length).toBeGreaterThan(0);
    if (moves[0]?.operation.kind === "move") {
      expect(moves[0].operation.before.row).toBe(2);
      expect(moves[0].operation.before.col).toBe(2);
      expect(moves[0].operation.after.row === 2 && moves[0].operation.after.col === 2).toBe(false);
    }
  });

  it("lets obstructing units OUTSIDE a region relocate away to improve it", async () => {
    // The user's real case: the sightline into the south region is blocked by
    // a building standing NORTH of it. Neither source nor destination touches
    // the region, yet moving the blocker away is the improvement.
    const surfaces = Array.from({ length: 64 }, (_, index) => ({ row: Math.floor(index / 8), col: index % 8, surface: "ground", analysisEnabled: true, probeAllowed: true, visibilityTraversable: true }));
    const context: DecisionContext = {
      projectId: "outside-blocker-project", designId: "outside-blocker-design", workingRevisionId: "outside-blocker-revision", projectVersion: "v1",
      placements: [{ id: "blocker", spaceUnitId: "unit", row: 2, col: 3, rotationDeg: 0, locked: false, instanceNumber: 1, displayCode: "A1", footprint: [{ row: 2, col: 3 }] }],
      availableSpaceUnits: [{ id: "unit", displayCode: "A", name: { zh: "单元", en: "Unit" }, category: "building", footprint: { w: 1, h: 1 }, heightM: 1, rotatable: false, metrics: { greenRatio: 0.3 }, supportedSimulationLayers: ["green-ratio"] }],
      grid: { rows: 8, cols: 8, cellSizeM: 1, surfaceRevision: "surface", surfaces },
      targetRegions: [{ id: "south", name: { zh: "南侧区域", en: "South" }, aliases: ["南侧"], source: "project", cells: Array.from({ length: 8 }, (_, col) => ({ row: 7, col })) }],
      spatialAnalysisParameters: { sunlight: { azimuthDeg: 135, elevationDeg: 42 }, wind: { directionDeg: 315, referenceSpeed: 4 }, visibility: { defaultEyeHeightM: 1.6 } },
      allowedOperations: ["move"], constraints: { maxPlacedUnits: 10, allowedCellCount: 64, lockedPlacementIds: [] }, scoringRuleVersion: "rules", simulationRuleVersion: "simulation-rules", metricCatalogRevision: "d".repeat(64),
      metricCatalog: [{
        metricId: "visual-permeability", businessName: { zh: "视觉通透性", en: "Visual permeability" }, aliases: ["视觉通透性", "通透性"],
        metricKind: "indicator", valueBasis: "raw", objectiveKind: "maximize", unit: "ratio", domain: [0, 1],
        dependencies: [], planningSupport: "actionable",
        operationSensitivity: { move: "direct", add: "direct", rotate: "direct", remove: "direct" },
        current: { score: 30, rawValue: 0.3 }
      }],
      analysisResults: []
    };
    const intent: DecisionIntent = {
      mode: "optimize",
      goals: [{ metricId: "visual-permeability", direction: "increase", priority: "primary", regionId: "south" }],
      regionIds: ["south"],
      referencedDisplayCodes: [], protectedDisplayCodes: [], forbiddenOperations: ["add", "rotate", "remove"], preferredOperations: ["move"], spaceUnitReferences: []
    };
    const preparation = await prepareGroundedDecisionPlanning({ intent, context, sourceRequirement: "帮我优化正南方中间区域的视觉通透性" });
    const proposal = await generateGroundedDecisionProposal({
      request: {
        requestId: "outside-blocker", requestedAt: "now", signal: new AbortController().signal,
        input: { context, normalizedRequirement: "帮我优化正南方中间区域的视觉通透性" },
        // Moving the blocker to the far north-east corner improves the region;
        // moving it anywhere near the region does not.
        evaluatePlan: async (operations) => {
          const operation = operations[0];
          if (operation?.kind !== "move") return { valid: true, globalDeltas: { "visual-permeability": -0.1 }, targetDeltas: {}, scoreDeltas: { overall: -1 }, metricObservations: {} };
          // Moving the blocker far away (north rows) improves the region;
          // keeping it near the south region does not.
          const helps = operation.after.row <= 2;
          if (!helps) return { valid: true, globalDeltas: { "visual-permeability": -0.1 }, targetDeltas: {}, scoreDeltas: { overall: -1 }, metricObservations: {} };
          return { valid: true, globalDeltas: { "visual-permeability": 0.2 }, targetDeltas: {}, scoreDeltas: { overall: 1 }, metricObservations: {} };
        }
      },
      intent,
      sourceRequirement: "帮我优化正南方中间区域的视觉通透性",
      preparation
    });
    expect(proposal.candidateOptions?.length ?? 0).toBeGreaterThan(0);
    const moves = proposal.operations.filter((proposed) => proposed.operation.kind === "move");
    expect(moves.length).toBeGreaterThan(0);
    if (moves[0]?.operation.kind === "move") {
      expect(moves[0].operation.before.id).toBe("blocker");
      expect(moves[0].operation.after.row).toBeLessThanOrEqual(2);
    }
  });
});
