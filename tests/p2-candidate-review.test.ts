import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CandidateLayout } from "@/domain/design";
import type { LayoutOperation } from "@/domain/layout";
import { candidateOperationStatus, createCandidateLayout, isActiveCandidate, normalizeCandidate, resolveCandidateLayoutStatus } from "@/engines/candidate-layout-engine";
import { compareCandidateAnalysis } from "@/engines/decision-engine/candidate-validation";
import { JsonProjectRepository, LocalStorageDesignRepository } from "@/repositories";
import { useStudioStore } from "@/features/studio/studio-store";
import { DESIGN_STORAGE_KEY } from "@/repositories/local-storage/LocalStorageDesignRepository";

function storage(options: { failWrites?: boolean } = {}) {
  const values = new Map<string, string>();
  return {
    get length() { return values.size; },
    clear: () => values.clear(),
    getItem: (key: string) => values.get(key) ?? null,
    key: (index: number) => Array.from(values.keys())[index] ?? null,
    removeItem: (key: string) => values.delete(key),
    setItem: (key: string, value: string) => {
      if (options.failWrites && key === DESIGN_STORAGE_KEY) throw new DOMException("quota", "QuotaExceededError");
      values.set(key, value);
    }
  } satisfies Storage;
}

function addOperation(id = "operation-a"): LayoutOperation {
  return {
    id,
    kind: "add",
    placement: { id: `placement-${id}`, spaceUnitId: "unit-a", row: 0, col: 0, rotationDeg: 0 }
  };
}

describe("P2 candidate review contracts", () => {
  beforeEach(() => {
    vi.stubGlobal("window", { localStorage: storage() });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("uses operationStatuses as the only persisted state source and normalizes legacy projections", () => {
    const candidate: CandidateLayout = {
      id: "candidate-1",
      projectId: "project-1",
      title: "Candidate",
      source: "ai",
      baseRevisionId: "revision-1",
      operations: [{ operation: addOperation(), state: "pending" }],
      operationStatuses: { "operation-a": "accepted" },
      status: "partially_accepted",
      createdAt: "2026-08-02T00:00:00.000Z",
      updatedAt: "2026-08-02T00:00:00.000Z"
    };
    expect(candidateOperationStatus(candidate, "operation-a")).toBe("accepted");
    expect(normalizeCandidate(candidate).operationStatuses?.["operation-a"]).toBe("accepted");
    expect(normalizeCandidate(candidate).operations[0].state).toBe('pending');
  });

  it("persists a submitted proposal snapshot without persisting input-controller state", () => {
    const operation = addOperation();
    const proposal = {
      userRequirement: "improve greenery",
      summary: "One safe suggestion",
      rationale: "The current layout has an available cell.",
      expectedImpacts: ["greenery"],
      warnings: [],
      assumptions: [],
      unresolvedConstraints: [],
      issues: [],
      operations: [{ operation, reason: "Add greenery", expectedImpact: "More greenery", risk: "Uses one cell", evidence: [], assumptions: [] }],
      requestBaseline: { contextFingerprint: "context", layoutFingerprint: "layout", analysisSummary: [] }
    };
    const candidate = createCandidateLayout({
      projectId: "project-1",
      designId: "design-1",
      baseRevisionId: "revision-1",
      title: proposal.summary,
      operations: [operation],
      source: "ai",
      decisionProposalSnapshot: proposal
    });
    const repository = new LocalStorageDesignRepository();
    repository.saveCandidate(candidate);
    expect(repository.getActiveCandidate("project-1", "design-1")?.decisionProposalSnapshot).toEqual({ ...proposal, schemaVersion: "1.1.0" });
  });

  it("does not restore a terminal or fully processed Candidate as active", () => {
    const repository = new LocalStorageDesignRepository();
    const operation = addOperation("terminal-operation");
    repository.saveCandidate({
      ...createCandidateLayout({ projectId: "project-1", designId: "design-1", baseRevisionId: "revision-1", title: "Done", operations: [operation] }),
      status: "completed",
      operationStatuses: { [operation.id]: "accepted" }
    });
    expect(repository.getActiveCandidate("project-1", "design-1")).toBeUndefined();

    repository.saveCandidate({
      ...createCandidateLayout({ projectId: "project-1", designId: "design-1", baseRevisionId: "revision-1", title: "Inconsistent legacy terminal", operations: [operation] }),
      status: "pending",
      operationStatuses: { [operation.id]: "rejected" }
    });
    expect(repository.getActiveCandidate("project-1", "design-1")).toBeUndefined();
  });

  it("treats accepted plus newly invalid operations as a non-active completed Candidate", () => {
    const first = addOperation("accepted-operation");
    const second = addOperation("invalid-operation");
    const candidate = {
      ...createCandidateLayout({ projectId: "project-1", baseRevisionId: "revision-1", title: "Partially processed", operations: [first, second] }),
      status: "partially_accepted" as const,
      operationStatuses: { [first.id]: "accepted" as const, [second.id]: "invalid" as const }
    };
    expect(resolveCandidateLayoutStatus(candidate)).toBe("completed");
    expect(isActiveCandidate(candidate)).toBe(false);
  });

  it("allocates a formal number only when an add candidate is accepted and refreshes its fingerprints", async () => {
    const project = await new JsonProjectRepository().getProjectOrThrow("dtwin-student-community");
    useStudioStore.getState().setInitialLayout(project, []);
    expect(useStudioStore.getState().createDemoCandidate(project)).toBe("valid");
    const candidate = useStudioStore.getState().candidate!;
    const firstOperation = candidate.operations[0].operation;
    expect(firstOperation.kind).toBe("add");
    if (firstOperation.kind !== "add") throw new Error("expected add operation");
    expect(firstOperation.placement.instanceNumber).toBeUndefined();
    const operationId = firstOperation.id;
    await expect(useStudioStore.getState().acceptCandidateOperationAsync(project, operationId)).resolves.toBe("valid");
    const accepted = useStudioStore.getState().candidate!;
    expect(useStudioStore.getState().placedUnits[0].instanceNumber).toBe(1);
    const acceptedOperation = accepted.operations[0].operation;
    expect(acceptedOperation.kind === "add" ? acceptedOperation.placement.instanceNumber : undefined).toBe(1);
    expect(accepted.baseLayoutFingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(accepted.baseContextFingerprint).toMatch(/^[0-9a-f]{64}$/);
  });

  it("keeps Candidate, allocator, history and interaction state unchanged when the coordinated write fails", async () => {
    const writeFailure = { failWrites: false };
    vi.stubGlobal("window", { localStorage: storage(writeFailure) });
    const project = await new JsonProjectRepository().getProjectOrThrow("dtwin-student-community");
    useStudioStore.getState().setInitialLayout(project, []);
    expect(useStudioStore.getState().createDemoCandidate(project)).toBe("valid");
    const before = useStudioStore.getState();
    const candidateBefore = structuredClone(before.candidate);
    const storageBefore = window.localStorage.getItem(DESIGN_STORAGE_KEY);
    const operationId = before.candidate?.operations[0]?.operation.id;
    if (!operationId) throw new Error("Expected a Candidate operation");

    writeFailure.failWrites = true;
    await expect(useStudioStore.getState().acceptCandidateOperationAsync(project, operationId)).resolves.toBe("invalid_transaction");
    const after = useStudioStore.getState();
    expect(after.placedUnits).toEqual(before.placedUnits);
    expect(after.nextInstanceNumberBySpaceUnitId).toEqual(before.nextInstanceNumberBySpaceUnitId);
    expect(after.candidate).toEqual(candidateBefore);
    expect(after.historyDepth).toBe(before.historyDepth);
    expect(after.canvasInteractionMode).toBe("candidate_review");
    expect(window.localStorage.getItem(DESIGN_STORAGE_KEY)).toBe(storageBefore);
  });

  it("clears a terminal completion summary after the next independent formal edit", async () => {
    const project = await new JsonProjectRepository().getProjectOrThrow("dtwin-student-community");
    useStudioStore.getState().setInitialLayout(project, []);
    expect(useStudioStore.getState().createDemoCandidate(project)).toBe("valid");
    await expect(useStudioStore.getState().acceptAllCandidateOperationsAsync(project)).resolves.toBe("valid");
    expect(isActiveCandidate(useStudioStore.getState().candidate)).toBe(false);
    const placedId = useStudioStore.getState().placedUnits[0]?.id;
    if (!placedId) throw new Error("Expected an accepted placement");
    useStudioStore.getState().selectPlacedUnit(placedId);
    expect(useStudioStore.getState().deleteSelectedSpaceUnit(project)).toBe("valid");
    expect(useStudioStore.getState().candidate).toBeUndefined();
  });

  it("establishes the persisted WorkingRevision before a draft Proposal baseline is fingerprinted", async () => {
    const project = await new JsonProjectRepository().getProjectOrThrow("dtwin-student-community");
    useStudioStore.getState().setInitialLayout(project, []);
    expect(useStudioStore.getState().workingRevisionId).toBeUndefined();
    const revisionId = useStudioStore.getState().ensureWorkingRevision(project);
    expect(revisionId).toMatch(/^revision-/);
    expect(useStudioStore.getState().workingRevisionId).toBe(revisionId);
    expect(new LocalStorageDesignRepository().getLatestWorkingRevision(project.id)?.id).toBe(revisionId);
  });

  it("marks an unfinished candidate stale after an external manual transaction", async () => {
    const project = await new JsonProjectRepository().getProjectOrThrow("dtwin-student-community");
    useStudioStore.getState().setInitialLayout(project, []);
    expect(useStudioStore.getState().createDemoCandidate(project)).toBe("valid");
    useStudioStore.getState().selectSpaceUnit(project.spaceUnits[0].id);
    expect(useStudioStore.getState().placeSpaceUnit(project, 0, 0)).toBe("valid");
    expect(useStudioStore.getState().candidate?.status).toBe("stale");
  });

  it("compares the current layout with the projection of remaining pending operations", async () => {
    const project = await new JsonProjectRepository().getProjectOrThrow("dtwin-student-community");
    useStudioStore.getState().setInitialLayout(project, []);
    expect(useStudioStore.getState().createDemoCandidate(project)).toBe("valid");
    const candidate = useStudioStore.getState().candidate!;
    const comparison = await compareCandidateAnalysis({
      project,
      candidate,
      placedUnits: useStudioStore.getState().placedUnits,
      workingRevisionId: useStudioStore.getState().workingRevisionId!,
      analysisState: { visibilityProbes: [], spatialAnalysisParameters: useStudioStore.getState().spatialAnalysisParameters }
    });
    expect(comparison.current.context.placements).toHaveLength(0);
    expect(comparison.projectedPlacedUnits.length).toBeGreaterThan(0);
    expect(comparison.deltas.length).toBeGreaterThan(0);
  });
});
