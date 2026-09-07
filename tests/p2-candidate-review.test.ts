import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CandidateLayout } from "@/domain/design";
import type { DecisionProposal } from "@/domain/decision";
import type { LayoutOperation } from "@/domain/layout";
import { candidateOperationStatus, candidateOptionEvaluationState, candidateOptionStatus, createCandidateLayout, isActiveCandidate, nextCandidateUpdatedAt, normalizeCandidate, resolveCandidateLayoutStatus } from "@/engines/candidate-layout-engine";
import { compareCandidateAnalysis } from "@/engines/decision-engine/candidate-validation";
import { DeterministicDecisionPlanner } from "@/engines/decision-engine/local-provider";
import { JsonProjectRepository, LocalStorageDesignRepository } from "@/repositories";
import { useStudioStore } from "@/features/studio/studio-store";
import { claimCandidatePlanningStudioSession, releaseCandidatePlanningStudioSession } from "@/features/studio/candidate-planning-gate";
import { useRuntimeFailureStore } from "@/features/studio/runtime-failure-store";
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

function replacementProposal(candidate: CandidateLayout, revisionId: string, proposalId: string, summary = "Latest immutable plan"): DecisionProposal {
  const contextFingerprint = candidate.baseContextFingerprint ?? "b".repeat(64);
  const layoutFingerprint = candidate.baseLayoutFingerprint ?? "a".repeat(64);
  return {
    proposalId,
    projectId: candidate.projectId,
    designId: candidate.designId,
    baseRevisionId: revisionId,
    baseLayoutFingerprint: layoutFingerprint,
    baseContextFingerprint: contextFingerprint,
    userRequirement: "按最新目标重新生成",
    summary,
    rationale: "Use the latest goal.",
    expectedImpacts: [],
    warnings: [],
    assumptions: [],
    unresolvedConstraints: [],
    issues: [],
    operations: candidate.operations.map((item) => ({ operation: item.operation, reason: "Latest goal", expectedImpact: "Safe replacement", risk: "None", evidence: [], assumptions: [] })),
    schemaVersion: "1.3.0",
    requestBaseline: { contextFingerprint, layoutFingerprint, analysisSummary: [] }
  };
}

describe("P2 candidate review contracts", () => {
  beforeEach(() => {
    vi.stubGlobal("window", { localStorage: storage() });
    useRuntimeFailureStore.getState().clearAll();
    useStudioStore.setState({ candidatePlanningGate: undefined, candidateRefreshStatus: "idle", candidateRefreshRequestId: undefined });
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
    await expect(useStudioStore.getState().acceptCandidateOperationAsync(project, operationId)).resolves.toEqual({ kind: "domain", status: "valid" });
    const accepted = useStudioStore.getState().candidate!;
    expect(useStudioStore.getState().placedUnits[0].instanceNumber).toBe(1);
    const acceptedOperation = accepted.operations[0].operation;
    expect(acceptedOperation.kind === "add" ? acceptedOperation.placement.instanceNumber : undefined).toBe(1);
    expect(accepted.baseLayoutFingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(accepted.baseContextFingerprint).toMatch(/^[0-9a-f]{64}$/);
  });

  it("keeps unrelated options pending after adopting one option atomically", async () => {
    const project = await new JsonProjectRepository().getProjectOrThrow("dtwin-student-community");
    useStudioStore.getState().setInitialLayout(project, []);
    expect(useStudioStore.getState().createDemoCandidate(project)).toBe("valid");
    const original = useStudioStore.getState().candidate!;
    const [first, second] = original.operations;
    if (!first || !second) throw new Error("Expected two demo operations");
    const candidate: CandidateLayout = {
      ...original,
      options: [
        { optionId: "option-a", title: "方案 A", operationIds: [first.operation.id], rank: 1, recommended: true, evaluationRevisionId: original.baseRevisionId, evaluationContextFingerprint: original.baseContextFingerprint, goalSatisfaction: [], overallScoreDelta: 1, summary: "A" },
        { optionId: "option-b", title: "方案 B", operationIds: [second.operation.id], rank: 2, recommended: false, evaluationRevisionId: original.baseRevisionId, evaluationContextFingerprint: original.baseContextFingerprint, goalSatisfaction: [], overallScoreDelta: 0.5, summary: "B" }
      ]
    };
    new LocalStorageDesignRepository().saveCandidate(candidate);
    useStudioStore.setState({ candidate });

    await expect(useStudioStore.getState().acceptCandidateOptionAsync(project, "option-a")).resolves.toEqual({ kind: "domain", status: "valid" });
    const committed = useStudioStore.getState().candidate!;
    expect(candidateOptionStatus(committed, "option-a")).toBe("accepted");
    expect(candidateOptionStatus(committed, "option-b")).toBe("pending");
    expect(committed.operationStatusReasons?.[second.operation.id]).toBeUndefined();
    expect(committed.status).toBe("partially_accepted");
    expect(candidateOptionEvaluationState(committed, "option-b")).toBe("refresh_required");
    expect(useStudioStore.getState().historyDepth).toBe(1);
  });

  it("closes only options in the same semantic alternative group", async () => {
    const project = await new JsonProjectRepository().getProjectOrThrow("dtwin-student-community");
    useStudioStore.getState().setInitialLayout(project, []);
    expect(useStudioStore.getState().createDemoCandidate(project)).toBe("valid");
    const original = useStudioStore.getState().candidate!;
    const [first, second] = original.operations;
    if (!first || !second) throw new Error("Expected two demo operations");
    const candidate: CandidateLayout = {
      ...original,
      options: [
        { optionId: "option-a", alternativeGroupId: "move-a3", title: "方案 A", operationIds: [first.operation.id], rank: 1, recommended: true, evaluationRevisionId: original.baseRevisionId, evaluationContextFingerprint: original.baseContextFingerprint, goalSatisfaction: [], overallScoreDelta: 1, summary: "A" },
        { optionId: "option-b", alternativeGroupId: "move-a3", title: "方案 B", operationIds: [second.operation.id], rank: 2, recommended: false, evaluationRevisionId: original.baseRevisionId, evaluationContextFingerprint: original.baseContextFingerprint, goalSatisfaction: [], overallScoreDelta: 0.5, summary: "B" }
      ]
    };
    new LocalStorageDesignRepository().saveCandidate(candidate);
    useStudioStore.setState({ candidate });

    await expect(useStudioStore.getState().acceptCandidateOptionAsync(project, "option-a")).resolves.toEqual({ kind: "domain", status: "valid" });
    const committed = useStudioStore.getState().candidate!;
    expect(candidateOptionStatus(committed, "option-a")).toBe("accepted");
    expect(candidateOptionStatus(committed, "option-b")).toBe("rejected");
    expect(committed.operationStatusReasons?.[second.operation.id]).toBe("alternative_not_selected");
    expect(committed.status).toBe("completed");
  });

  it("refreshes a compatible remaining option against the new base and allows a second adoption", async () => {
    const project = await new JsonProjectRepository().getProjectOrThrow("dtwin-student-community");
    useStudioStore.getState().setInitialLayout(project, []);
    expect(useStudioStore.getState().createDemoCandidate(project)).toBe("valid");
    const original = useStudioStore.getState().candidate!;
    const [first, second] = original.operations;
    if (!first || !second) throw new Error("Expected two demo operations");
    const goalSet: import("@/domain/decision").GroundedGoalSet = {
      goalSetId: "explicit-add-goal-set",
      primaryGoals: [],
      secondaryGoals: [],
      hardConstraints: [],
      softConstraints: [],
      protectedDisplayCodes: [],
      allowedOperations: ["add" as const],
      preferredOperations: ["add" as const],
      forbiddenOperations: ["remove" as const],
      assumptions: [],
      planningCoverage: [], coverageCompleteness: "complete",
      sourceRequirement: "新增两个空间单元",
      metricCatalogRevision: "a".repeat(64)
    };
    const candidate: CandidateLayout = {
      ...original,
      decisionProposalSnapshot: {
        userRequirement: "新增两个空间单元",
        summary: "两个兼容建议",
        rationale: "明确新增操作",
        expectedImpacts: [], warnings: [], assumptions: [], unresolvedConstraints: [], issues: [], operations: [], groundedGoalSet: goalSet,
        requestBaseline: { contextFingerprint: "context", layoutFingerprint: "layout", analysisSummary: [] }
      },
      options: [
        { optionId: "option-a", title: "方案 A", operationIds: [first.operation.id], rank: 1, recommended: true, evaluationRevisionId: original.baseRevisionId, evaluationContextFingerprint: original.baseContextFingerprint, goalSatisfaction: [], overallScoreDelta: 0, summary: "A" },
        { optionId: "option-b", title: "方案 B", operationIds: [second.operation.id], rank: 2, recommended: false, evaluationRevisionId: original.baseRevisionId, evaluationContextFingerprint: original.baseContextFingerprint, goalSatisfaction: [], overallScoreDelta: 0, summary: "B" }
      ]
    };
    new LocalStorageDesignRepository().saveCandidate(candidate);
    useStudioStore.setState({ candidate });

    await expect(useStudioStore.getState().acceptCandidateOptionAsync(project, "option-a")).resolves.toEqual({ kind: "domain", status: "valid" });
    await vi.waitFor(() => expect(useStudioStore.getState().candidateRefreshStatus).toBe("idle"), { timeout: 10_000, interval: 50 });
    const refreshed = useStudioStore.getState().candidate!;
    expect(candidateOptionStatus(refreshed, "option-b")).toBe("pending");
    expect(candidateOptionEvaluationState(refreshed, "option-b")).toBe("fresh");
    await expect(useStudioStore.getState().acceptCandidateOptionAsync(project, "option-b")).resolves.toEqual({ kind: "domain", status: "valid" });
    expect(useStudioStore.getState().placedUnits).toHaveLength(2);
    expect(useStudioStore.getState().historyDepth).toBe(2);
  }, 15_000);

  it("preserves complete dual-primary goal identity when remaining options refresh", async () => {
    const project = await new JsonProjectRepository().getProjectOrThrow("dtwin-student-community");
    useStudioStore.getState().setInitialLayout(project, []);
    const revisionId = useStudioStore.getState().ensureWorkingRevision(project)!;
    const context = (await import("@/engines/decision-engine/context")).buildDecisionContext({ project, placedUnits: [], workingRevisionId: revisionId });
    const bundle = await context;
    const proposal = await new DeterministicDecisionPlanner().generate({
      requestId: "dual-goal-refresh", requestedAt: "2026-08-12T00:00:00.000Z", signal: new AbortController().signal,
      input: { context: bundle.context, normalizedRequirement: "dual-goal" }
    }, {
      mode: "optimize",
      goals: [
        { metricId: "target-open-cell-ratio", direction: "increase", priority: "primary", regionId: "south" },
        { metricId: "green-ratio", direction: "increase", priority: "primary", regionId: "south" }
      ],
      regionIds: ["south"], referencedDisplayCodes: [], protectedDisplayCodes: [], forbiddenOperations: ["remove"], preferredOperations: ["move"], maxOverallScoreDecrease: 3, spaceUnitReferences: []
    }, "左下角有点挤，绿化也不够。");
    const goalIds = proposal.groundedGoalSet?.primaryGoals.map((goal) => goal.goalId);
    expect(goalIds).toHaveLength(2);
    expect(proposal.candidateOptions?.every((option) => goalIds?.every((goalId) => option.goalSatisfaction.some((goal) => goal.goalId === goalId)))).toBe(true);
    expect(proposal.groundedGoalSet?.planningCoverage).toHaveLength(2);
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
    await expect(useStudioStore.getState().acceptCandidateOperationAsync(project, operationId)).resolves.toMatchObject({ kind: "runtime_failure" });
    const after = useStudioStore.getState();
    expect(after.placedUnits).toEqual(before.placedUnits);
    expect(after.nextInstanceNumberBySpaceUnitId).toEqual(before.nextInstanceNumberBySpaceUnitId);
    expect(after.candidate).toEqual(candidateBefore);
    expect(after.historyDepth).toBe(before.historyDepth);
    expect(after.canvasInteractionMode).toBe("candidate_review");
    expect(window.localStorage.getItem(DESIGN_STORAGE_KEY)).toBe(storageBefore);
  });

  it("replaces an active Candidate in one envelope write and preserves it when replacement persistence fails", () => {
    const writeFailure = { failWrites: false };
    const candidateStorage = storage(writeFailure);
    const repository = new LocalStorageDesignRepository(candidateStorage);
    const currentOperation = addOperation("current-operation");
    const nextOperation = addOperation("next-operation");
    const current = createCandidateLayout({ projectId: "project-1", designId: "design-1", baseRevisionId: "revision-1", title: "Current", operations: [currentOperation] });
    const next = createCandidateLayout({ projectId: "project-1", designId: "design-1", baseRevisionId: "revision-1", title: "Next", operations: [nextOperation] });
    repository.saveCandidate(current);
    const before = candidateStorage.getItem(DESIGN_STORAGE_KEY);

    writeFailure.failWrites = true;
    expect(() => repository.replaceActiveCandidate({ currentCandidateId: current.id, expectedUpdatedAt: current.updatedAt, nextCandidate: next })).toThrow();
    expect(candidateStorage.getItem(DESIGN_STORAGE_KEY)).toBe(before);
    expect(repository.getActiveCandidate("project-1", "design-1")?.id).toBe(current.id);

    writeFailure.failWrites = false;
    const replaced = repository.replaceActiveCandidate({ currentCandidateId: current.id, expectedUpdatedAt: current.updatedAt, nextCandidate: next });
    expect(replaced.previous.status).toBe("completed");
    expect(replaced.previous.operationStatuses?.[currentOperation.id]).toBe("rejected");
    expect(replaced.previous.operationStatusReasons?.[currentOperation.id]).toBe("replaced_by_new_plan");
    expect(Date.parse(replaced.current.updatedAt)).toBeGreaterThanOrEqual(Date.parse(current.updatedAt));
    expect(repository.getActiveCandidate("project-1", "design-1")?.id).toBe(next.id);
  });

  it("blocks every Candidate mutation while an Assistant planning gate is active", async () => {
    const project = await new JsonProjectRepository().getProjectOrThrow("dtwin-student-community");
    useStudioStore.getState().setInitialLayout(project, []);
    expect(useStudioStore.getState().createDemoCandidate(project)).toBe("valid");
    const candidate = useStudioStore.getState().candidate!;
    const operationId = candidate.operations[0]?.operation.id;
    if (!operationId) throw new Error("Expected a Candidate operation");
    const before = structuredClone(useStudioStore.getState().placedUnits);

    const gateId = useStudioStore.getState().beginCandidatePlanningGate("assistant-operation-lock");
    expect(gateId).toBeTruthy();
    expect(useStudioStore.getState().candidateRefreshRequestId).toBeUndefined();
    expect(useStudioStore.getState().acceptCandidateOperation(project, operationId)).toBe("candidate_operation_locked");
    await expect(useStudioStore.getState().acceptCandidateOperationAsync(project, operationId)).resolves.toEqual({ kind: "domain", status: "candidate_operation_locked" });
    await expect(useStudioStore.getState().acceptAllCandidateOperationsAsync(project)).resolves.toEqual({ kind: "domain", status: "candidate_operation_locked" });
    await expect(useStudioStore.getState().refreshCandidateOptionsAsync(project)).resolves.toEqual({ kind: "domain", status: "candidate_operation_locked" });
    expect(useStudioStore.getState().rejectCandidateOperation(project, operationId)).toBe("candidate_operation_locked");
    expect(useStudioStore.getState().rejectCandidate()).toBe("candidate_operation_locked");
    expect(useStudioStore.getState().placedUnits).toEqual(before);
    expect(useStudioStore.getState().candidate?.id).toBe(candidate.id);
  });

  it("uses an immutable Proposal snapshot and replaces only after full gate CAS validation", async () => {
    const project = await new JsonProjectRepository().getProjectOrThrow("dtwin-student-community");
    useStudioStore.getState().setInitialLayout(project, []);
    const revisionId = useStudioStore.getState().ensureWorkingRevision(project)!;
    expect(useStudioStore.getState().createDemoCandidate(project)).toBe("valid");
    const demo = useStudioStore.getState().candidate!;
    const current = { ...demo, baseLayoutFingerprint: "a".repeat(64), baseContextFingerprint: "b".repeat(64) };
    new LocalStorageDesignRepository().saveCandidate(current);
    useStudioStore.setState({ candidate: current });
    const snapshot = current.decisionProposalSnapshot;
    const replacement = {
      proposalId: "replacement-proposal", projectId: project.id, baseRevisionId: revisionId,
      baseLayoutFingerprint: current.baseLayoutFingerprint,
      baseContextFingerprint: current.baseContextFingerprint,
      userRequirement: "按最新目标重新生成", summary: "Latest immutable plan", rationale: "Use the latest goal.",
      expectedImpacts: [], warnings: [], assumptions: [], unresolvedConstraints: [], issues: [],
      operations: current.operations.map((item) => ({ operation: item.operation, reason: "Latest goal", expectedImpact: "Safe replacement", risk: "None", evidence: [], assumptions: [] })),
      schemaVersion: "1.3.0" as const,
      requestBaseline: { contextFingerprint: current.baseContextFingerprint, layoutFingerprint: current.baseLayoutFingerprint, analysisSummary: snapshot?.requestBaseline.analysisSummary ?? [] }
    };
    const lease = useStudioStore.getState().beginCandidatePlanningGate("assistant-operation-replace")!;
    expect(useStudioStore.getState().stageCandidateReplacement(lease, replacement)).toBe(true);
    const pending = useStudioStore.getState().candidatePlanningGate;
    expect(pending?.phase).toBe("pending_replacement");
    expect(Object.isFrozen(pending?.phase === "pending_replacement" ? pending.proposalSnapshot : undefined)).toBe(true);
    replacement.summary = "Mutated outside the gate";
    expect(pending?.phase === "pending_replacement" ? pending.proposalSnapshot.summary : undefined).toBe("Latest immutable plan");
    const historyBefore = useStudioStore.getState().historyDepth;
    const counterBefore = structuredClone(useStudioStore.getState().nextInstanceNumberBySpaceUnitId);
    expect((await useStudioStore.getState().confirmCandidateReplacement(project, useStudioStore.getState().candidatePlanningGate!.gateId))?.status).toBe("valid");
    expect(useStudioStore.getState().candidate?.id).not.toBe(current.id);
    expect(useStudioStore.getState().candidatePlanningGate).toBeUndefined();
    expect(useStudioStore.getState().historyDepth).toBe(historyBefore);
    expect(useStudioStore.getState().nextInstanceNumberBySpaceUnitId).toEqual(counterBefore);
    expect(useStudioStore.getState().placedUnits).toHaveLength(0);
  });

  it("keeps a stale replacement gate and leaves the original Candidate unchanged", async () => {
    const project = await new JsonProjectRepository().getProjectOrThrow("dtwin-student-community");
    useStudioStore.getState().setInitialLayout(project, []);
    expect(useStudioStore.getState().createDemoCandidate(project)).toBe("valid");
    const candidate = useStudioStore.getState().candidate!;
    const lease = useStudioStore.getState().beginCandidatePlanningGate("assistant-operation-stale")!;
    const proposal = {
      proposalId: "stale-proposal", projectId: project.id, baseRevisionId: candidate.baseRevisionId,
      baseLayoutFingerprint: "a".repeat(64), baseContextFingerprint: "b".repeat(64), userRequirement: "优化",
      summary: "Stale", rationale: "Stale", expectedImpacts: [], warnings: [], assumptions: [], unresolvedConstraints: [], issues: [], operations: [],
      schemaVersion: "1.3.0" as const, requestBaseline: { contextFingerprint: "b".repeat(64), layoutFingerprint: "a".repeat(64), analysisSummary: [] }
    };
    expect(useStudioStore.getState().stageCandidateReplacement(lease, proposal)).toBe(true);
    useStudioStore.setState({ candidate: { ...candidate, updatedAt: nextCandidateUpdatedAt(candidate.updatedAt) } });
    expect((await useStudioStore.getState().confirmCandidateReplacement(project, useStudioStore.getState().candidatePlanningGate!.gateId))?.status).toBe("stale_operation");
    expect(useStudioStore.getState().candidate?.id).toBe(candidate.id);
    expect(useStudioStore.getState().candidatePlanningGate?.phase).toBe("replacement_stale");
  });

  it("preserves the gate through conversation clear and clears it through design lifecycle", async () => {
    const project = await new JsonProjectRepository().getProjectOrThrow("dtwin-student-community");
    useStudioStore.getState().setInitialLayout(project, []);
    expect(useStudioStore.getState().createDemoCandidate(project)).toBe("valid");
    expect(useStudioStore.getState().beginCandidatePlanningGate("assistant-operation-clear")).toBeTruthy();
    const assistantStore = (await import("@/features/studio/decision-assistant-store")).useDecisionAssistantStore;
    assistantStore.getState().clearConversation();
    expect(useStudioStore.getState().candidatePlanningGate).toBeDefined();

    expect(useStudioStore.getState().beginCandidatePlanningGate("assistant-operation-switch")).toBeTruthy();
    useStudioStore.getState().setVersionContext("another-design", "another-revision");
    expect(useStudioStore.getState().candidatePlanningGate).toBeUndefined();
  });

  it("keeps a pending replacement through ordinary turns and gives every newer Proposal a new generation", async () => {
    const project = await new JsonProjectRepository().getProjectOrThrow("dtwin-student-community");
    useStudioStore.getState().setInitialLayout(project, []);
    const revisionId = useStudioStore.getState().ensureWorkingRevision(project)!;
    expect(useStudioStore.getState().createDemoCandidate(project)).toBe("valid");
    const current = useStudioStore.getState().candidate!;
    const candidate = { ...current, baseLayoutFingerprint: "a".repeat(64), baseContextFingerprint: "b".repeat(64) };
    new LocalStorageDesignRepository().saveCandidate(candidate);
    useStudioStore.setState({ candidate });

    const firstLease = useStudioStore.getState().beginCandidatePlanningGate("assistant-proposal-a")!;
    expect(useStudioStore.getState().stageCandidateReplacement(firstLease, replacementProposal(candidate, revisionId, "proposal-a", "Proposal A"))).toBe(true);
    const firstGate = useStudioStore.getState().candidatePlanningGate!;
    expect(firstGate.phase).toBe("pending_replacement");

    const ordinaryLease = useStudioStore.getState().beginCandidatePlanningGate("assistant-explanation")!;
    useStudioStore.getState().resolveCandidatePlanningTurn(ordinaryLease, "ordinary");
    expect(useStudioStore.getState().candidatePlanningGate?.gateId).toBe(firstGate.gateId);
    expect(useStudioStore.getState().candidatePlanningGate?.phase).toBe("pending_replacement");

    const cancelledLease = useStudioStore.getState().beginCandidatePlanningGate("assistant-cancelled")!;
    useStudioStore.getState().resolveCandidatePlanningTurn(cancelledLease, "cancelled");
    expect(useStudioStore.getState().candidatePlanningGate?.gateId).toBe(firstGate.gateId);

    const secondLease = useStudioStore.getState().beginCandidatePlanningGate("assistant-proposal-b")!;
    expect(useStudioStore.getState().stageCandidateReplacement(secondLease, replacementProposal(candidate, revisionId, "proposal-b", "Proposal B"))).toBe(true);
    const secondGate = useStudioStore.getState().candidatePlanningGate!;
    expect(secondGate.gateId).not.toBe(firstGate.gateId);
    expect(secondGate.replacementGeneration).toBeGreaterThan(firstGate.replacementGeneration);
    expect(secondGate.phase === "pending_replacement" ? secondGate.proposalSnapshot.summary : undefined).toBe("Proposal B");

    useStudioStore.getState().cancelPendingCandidateReplacement(firstGate.gateId);
    expect(useStudioStore.getState().candidatePlanningGate?.gateId).toBe(secondGate.gateId);
    await expect(useStudioStore.getState().confirmCandidateReplacement(project, firstGate.gateId)).resolves.toBeUndefined();
  });

  it("turns a repository replacement conflict into a stale gate with authoritative Candidate state and no RuntimeError", async () => {
    const project = await new JsonProjectRepository().getProjectOrThrow("dtwin-student-community");
    useStudioStore.getState().setInitialLayout(project, []);
    const revisionId = useStudioStore.getState().ensureWorkingRevision(project)!;
    expect(useStudioStore.getState().createDemoCandidate(project)).toBe("valid");
    const original = useStudioStore.getState().candidate!;
    const current = { ...original, baseLayoutFingerprint: "a".repeat(64), baseContextFingerprint: "b".repeat(64) };
    const repository = new LocalStorageDesignRepository();
    repository.saveCandidate(current);
    useStudioStore.setState({ candidate: current });
    const lease = useStudioStore.getState().beginCandidatePlanningGate("assistant-conflict")!;
    expect(useStudioStore.getState().stageCandidateReplacement(lease, replacementProposal(current, revisionId, "proposal-conflict"))).toBe(true);
    const gateId = useStudioStore.getState().candidatePlanningGate!.gateId;
    const authoritative = { ...current, updatedAt: nextCandidateUpdatedAt(current.updatedAt) };
    repository.saveCandidate(authoritative);
    const failuresBefore = Object.keys(useRuntimeFailureStore.getState().failures);
    const layoutBefore = structuredClone(useStudioStore.getState().placedUnits);
    const historyBefore = useStudioStore.getState().historyDepth;

    await expect(useStudioStore.getState().confirmCandidateReplacement(project, gateId)).resolves.toMatchObject({ status: "stale_operation", command: { kind: "domain", status: "stale_operation" } });
    expect(useStudioStore.getState().candidatePlanningGate?.phase).toBe("replacement_stale");
    expect(useStudioStore.getState().candidate?.updatedAt).toBe(authoritative.updatedAt);
    expect(useStudioStore.getState().placedUnits).toEqual(layoutBefore);
    expect(useStudioStore.getState().historyDepth).toBe(historyBefore);
    expect(Object.keys(useRuntimeFailureStore.getState().failures)).toEqual(failuresBefore);
    await expect(useStudioStore.getState().confirmCandidateReplacement(project, gateId)).resolves.toBeUndefined();
  });

  it("uses an owner token so a StrictMode cleanup cannot clear a remounted Studio session", async () => {
    vi.useFakeTimers();
    try {
      const project = await new JsonProjectRepository().getProjectOrThrow("dtwin-student-community");
      useStudioStore.getState().setInitialLayout(project, []);
      expect(useStudioStore.getState().createDemoCandidate(project)).toBe("valid");
      expect(useStudioStore.getState().beginCandidatePlanningGate("assistant-owner")).toBeTruthy();
      const firstOwner = claimCandidatePlanningStudioSession(`${project.id}:draft`);
      releaseCandidatePlanningStudioSession(firstOwner);
      const remountedOwner = claimCandidatePlanningStudioSession(`${project.id}:draft`);
      await vi.runAllTimersAsync();
      expect(useStudioStore.getState().candidatePlanningGate).toBeDefined();
      releaseCandidatePlanningStudioSession(remountedOwner);
      await vi.runAllTimersAsync();
      expect(useStudioStore.getState().candidatePlanningGate).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it("drops late refresh resolution and rejection after staging without writing Candidate state or RuntimeError", async () => {
    const project = await new JsonProjectRepository().getProjectOrThrow("dtwin-student-community");
    useStudioStore.getState().setInitialLayout(project, []);
    expect(useStudioStore.getState().createDemoCandidate(project)).toBe("valid");
    const original = useStudioStore.getState().candidate!;
    const operations = original.operations.slice(0, 2);
    if (operations.length < 2) throw new Error("Expected two demo operations");
    const candidate: CandidateLayout = {
      ...original,
      baseLayoutFingerprint: "a".repeat(64),
      baseContextFingerprint: "b".repeat(64),
      operations,
      decisionProposalSnapshot: {
        userRequirement: "refresh",
        summary: "Refresh",
        rationale: "Refresh",
        expectedImpacts: [], warnings: [], assumptions: [], unresolvedConstraints: [], issues: [], operations: [],
        groundedGoalSet: {
          goalSetId: "refresh-goals", primaryGoals: [], secondaryGoals: [], hardConstraints: [], softConstraints: [], protectedDisplayCodes: [],
          allowedOperations: ["add"], preferredOperations: ["add"], forbiddenOperations: ["remove"], assumptions: [], planningCoverage: [], coverageCompleteness: "complete",
          sourceRequirement: "refresh", metricCatalogRevision: "c".repeat(64)
        },
        requestBaseline: { contextFingerprint: "b".repeat(64), layoutFingerprint: "a".repeat(64), analysisSummary: [] }
      },
      options: operations.map((item, index) => ({
        optionId: `refresh-option-${index}`,
        title: `Option ${index}`,
        operationIds: [item.operation.id],
        rank: index + 1,
        recommended: index === 0,
        evaluationRevisionId: original.baseRevisionId,
        evaluationContextFingerprint: "d".repeat(64),
        goalSatisfaction: [],
        overallScoreDelta: 0,
        summary: `Option ${index}`
      }))
    };
    const originalCrypto = globalThis.crypto;
    for (const outcome of ["resolve", "reject"] as const) {
      new LocalStorageDesignRepository().saveCandidate(candidate);
      useStudioStore.setState({ candidate, candidatePlanningGate: undefined, candidateRefreshStatus: "idle", candidateRefreshRequestId: undefined });
      let resolveDigest: (value: ArrayBuffer) => void = () => undefined;
      let rejectDigest: (reason?: unknown) => void = () => undefined;
      const digest = new Promise<ArrayBuffer>((resolve, reject) => {
        resolveDigest = resolve;
        rejectDigest = reject;
      });
      vi.stubGlobal("crypto", {
        getRandomValues: originalCrypto.getRandomValues.bind(originalCrypto),
        randomUUID: originalCrypto.randomUUID.bind(originalCrypto),
        subtle: { digest: () => digest }
      });

      const failuresBefore = Object.keys(useRuntimeFailureStore.getState().failures);
      const refresh = useStudioStore.getState().refreshCandidateOptionsAsync(project);
      expect(useStudioStore.getState().candidateRefreshStatus).toBe("refreshing");
      expect(useStudioStore.getState().beginCandidatePlanningGate(`assistant-invalidates-refresh-${outcome}`)).toBeTruthy();
      if (outcome === "resolve") resolveDigest(new Uint8Array(32).buffer);
      else rejectDigest(new Error("late refresh failure"));
      await expect(refresh).resolves.toEqual({ kind: "domain", status: "stale_operation" });
      expect(useStudioStore.getState().candidate?.updatedAt).toBe(candidate.updatedAt);
      expect(Object.keys(useRuntimeFailureStore.getState().failures)).toEqual(failuresBefore);
    }
  });

  it("rejects an obsolete remaining-option refresh with a candidate compare-and-swap guard", () => {
    const candidateStorage = storage();
    const repository = new LocalStorageDesignRepository(candidateStorage);
    const operation = addOperation("cas-operation");
    const candidate = createCandidateLayout({ projectId: "project-1", designId: "design-1", baseRevisionId: "revision-13", title: "Current", operations: [operation] });
    repository.saveCandidate(candidate);
    const advanced = { ...candidate, baseRevisionId: "revision-14", updatedAt: "2026-08-10T01:00:00.000Z" };
    repository.saveCandidate(advanced);

    expect(() => repository.compareAndSwapCandidate({
      candidateId: candidate.id,
      expectedUpdatedAt: candidate.updatedAt,
      expectedBaseRevisionId: candidate.baseRevisionId,
      expectedBaseContextFingerprint: candidate.baseContextFingerprint,
      candidate: { ...candidate, updatedAt: "2026-08-10T01:00:01.000Z" }
    })).toThrow(/changed before its remaining options were refreshed/);
    expect(repository.getActiveCandidate("project-1", "design-1")?.baseRevisionId).toBe("revision-14");
  });

  it("clears a terminal completion summary after the next independent formal edit", async () => {
    const project = await new JsonProjectRepository().getProjectOrThrow("dtwin-student-community");
    useStudioStore.getState().setInitialLayout(project, []);
    expect(useStudioStore.getState().createDemoCandidate(project)).toBe("valid");
    await expect(useStudioStore.getState().acceptAllCandidateOperationsAsync(project)).resolves.toEqual({ kind: "domain", status: "valid" });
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

  it("marks a repeated candidate transparently instead of blocking it", async () => {
    const { deriveRepeatedCandidateNote } = await import("@/features/studio/decision-assistant-store");
    const proposalWith = (operationIds: string[]): DecisionProposal => ({
      proposalId: `proposal-${operationIds.join("-") || "empty"}`,
      projectId: "project-study", designId: "design-study", baseRevisionId: "revision", baseLayoutFingerprint: "a".repeat(64), baseContextFingerprint: "b".repeat(64),
      userRequirement: "改善绿化", summary: "已生成方案。", rationale: "r", expectedImpacts: [], warnings: [], assumptions: [],
      unresolvedConstraints: [], issues: [], operations: [], groundedGoalSet: {
        goalSetId: "grounded-test", primaryGoals: [], secondaryGoals: [], hardConstraints: [], softConstraints: [],
        protectedDisplayCodes: [], allowedOperations: ["add"], preferredOperations: ["add"], forbiddenOperations: [],
        planningCoverage: [], assumptions: [], maxOverallScoreDecrease: 3, coverageCompleteness: "legacy-limited",
        sourceRequirement: "改善绿化", metricCatalogRevision: "c".repeat(64)
      },
      candidateOptions: [{
        optionId: "option-1", title: "方案 A", operationIds, rank: 1, recommended: true,
        evaluationRevisionId: "revision", evaluationContextFingerprint: "c".repeat(64),
        goalSatisfaction: [], overallScoreDelta: 1, summary: "满足当前主要目标。"
      }],
      schemaVersion: "1.3.0", requestBaseline: { contextFingerprint: "b".repeat(64), layoutFingerprint: "a".repeat(64), analysisSummary: [] }
    });
    expect(deriveRepeatedCandidateNote(undefined)).toBeUndefined();
    expect(deriveRepeatedCandidateNote(proposalWith(["operation-a"]))).toBeUndefined();
    expect(deriveRepeatedCandidateNote(proposalWith(["operation-a"]))).toContain("与上一次方案相同");
    expect(deriveRepeatedCandidateNote(proposalWith(["operation-b"]))).toBeUndefined();
  });

  it("recognizes physically identical options across proposals despite re-hashed operation ids", async () => {
    const { deriveRepeatedCandidateNote } = await import("@/features/studio/decision-assistant-store");
    const makeProposal = (operationId: string, row: number): DecisionProposal => ({
      proposalId: `proposal-${operationId}`,
      projectId: "project-study", designId: "design-study", baseRevisionId: "revision", baseLayoutFingerprint: "a".repeat(64), baseContextFingerprint: "b".repeat(64),
      userRequirement: "改善绿化", summary: "已生成方案。", rationale: "r", expectedImpacts: [], warnings: [], assumptions: [],
      unresolvedConstraints: [], issues: [],
      operations: [{
        operation: { id: operationId, kind: "add", placement: { id: `decision-placement-${operationId}`, spaceUnitId: "landscape-1", row, col: 3, rotationDeg: 0 } } as LayoutOperation,
        reason: "新增景观以改善当前主要目标。", expectedImpact: "本地评分会重新计算。", risk: "占用网格。", evidence: [], assumptions: []
      }],
      groundedGoalSet: {
        goalSetId: "grounded-test", primaryGoals: [], secondaryGoals: [], hardConstraints: [], softConstraints: [],
        protectedDisplayCodes: [], allowedOperations: ["add"], preferredOperations: ["add"], forbiddenOperations: [],
        planningCoverage: [], assumptions: [], maxOverallScoreDecrease: 3, coverageCompleteness: "legacy-limited",
        sourceRequirement: "改善绿化", metricCatalogRevision: "c".repeat(64)
      },
      candidateOptions: [{
        optionId: "option-1", title: "方案 A", operationIds: [operationId], rank: 1, recommended: true,
        evaluationRevisionId: "revision", evaluationContextFingerprint: "c".repeat(64),
        goalSatisfaction: [], overallScoreDelta: 1, summary: "满足当前主要目标。"
      }],
      schemaVersion: "1.3.0", requestBaseline: { contextFingerprint: "b".repeat(64), layoutFingerprint: "a".repeat(64), analysisSummary: [] }
    });
    expect(deriveRepeatedCandidateNote(makeProposal("op-a1", 5))).toBeUndefined();
    expect(deriveRepeatedCandidateNote(makeProposal("op-b2", 5))).toContain("与上一次方案相同");
    expect(deriveRepeatedCandidateNote(makeProposal("op-c3", 6))).toBeUndefined();
  });
});
