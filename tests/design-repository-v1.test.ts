import { describe, expect, it } from "vitest";
import type { CandidateLayout } from "@/domain/design";
import type { DesignLayout } from "@/domain/types";
import {
  DESIGN_STORAGE_KEY,
  LEGACY_ANALYSIS_STATE_V1_1,
  LEGACY_DESIGN_STORAGE_KEY,
  LocalStorageDesignRepository
} from "@/repositories/local-storage/LocalStorageDesignRepository";

function createStorage(options?: { failV1Writes?: boolean }) {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (key: string) => store.get(key) ?? null,
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    removeItem: (key: string) => store.delete(key),
    setItem: (key: string, value: string) => {
      if (options?.failV1Writes && key === DESIGN_STORAGE_KEY) throw new DOMException("Quota exceeded", "QuotaExceededError");
      store.set(key, value);
    }
  } satisfies Storage;
}

function design(overrides: Partial<DesignLayout> = {}): DesignLayout {
  return {
    designId: "design-v1",
    projectId: "dtwin-student-community",
    title: "Versioned design",
    nickname: "Tester",
    placedUnits: [{ id: "a", spaceUnitId: "arch-study-knowledge", row: 5, col: 5, rotationDeg: 0 }],
    createdAt: "2026-07-01T00:00:00.000Z",
    updatedAt: "2026-07-01T00:00:00.000Z",
    schemaVersion: "0.2.0",
    projectVersion: "project-1",
    ruleSetVersion: "rules-1",
    simulationVersion: "simulation-1",
    ...overrides
  };
}

function candidate(overrides: Partial<CandidateLayout> = {}): CandidateLayout {
  return {
    id: "candidate-1",
    projectId: "dtwin-student-community",
    title: "Candidate",
    source: "local-demo",
    baseRevisionId: "revision-1",
    operations: [{ operation: { id: "op-1", kind: "add", placement: { id: "placement-1", spaceUnitId: "arch-life-leisure", row: 11, col: 11, rotationDeg: 0 } } }],
    operationStatuses: { "op-1": "pending" },
    status: "pending",
    createdAt: "2026-07-01T00:00:00.000Z",
    updatedAt: "2026-07-01T00:00:00.000Z",
    ...overrides
  };
}

describe("LocalStorageDesignRepository v1", () => {
  it("migrates valid v0 records item-by-item without changing v0 and is idempotent", () => {
    const storage = createStorage();
    const rawV0 = JSON.stringify([design(), { designId: 42 }, design({ designId: "design-v2" })]);
    storage.setItem(LEGACY_DESIGN_STORAGE_KEY, rawV0);

    const first = new LocalStorageDesignRepository(storage);
    expect(first.listDesigns()).toHaveLength(2);
    expect(first.getMigrationDiagnostics()).toMatchObject({ attempted: true, migratedCount: 2, skippedCount: 1 });
    expect(storage.getItem(LEGACY_DESIGN_STORAGE_KEY)).toBe(rawV0);
    const firstV1 = storage.getItem(DESIGN_STORAGE_KEY);

    const second = new LocalStorageDesignRepository(storage);
    expect(second.listDesigns()).toHaveLength(2);
    expect(storage.getItem(DESIGN_STORAGE_KEY)).toBe(firstV1);
    expect(storage.getItem(LEGACY_DESIGN_STORAGE_KEY)).toBe(rawV0);
  });

  it("preserves bad JSON and retries safely when v1 write fails", () => {
    const badStorage = createStorage();
    badStorage.setItem(LEGACY_DESIGN_STORAGE_KEY, "not-json");
    expect(new LocalStorageDesignRepository(badStorage).listDesigns()).toEqual([]);
    expect(badStorage.getItem(LEGACY_DESIGN_STORAGE_KEY)).toBe("not-json");

    const invalidV1Storage = createStorage();
    const preservedV1 = "{invalid-v1";
    invalidV1Storage.setItem(DESIGN_STORAGE_KEY, preservedV1);
    invalidV1Storage.setItem(LEGACY_DESIGN_STORAGE_KEY, JSON.stringify([design()]));
    expect(new LocalStorageDesignRepository(invalidV1Storage).listDesigns()).toHaveLength(1);
    expect(invalidV1Storage.getItem(DESIGN_STORAGE_KEY)).toBe(preservedV1);

    const quotaStorage = createStorage({ failV1Writes: true });
    const rawV0 = JSON.stringify([design()]);
    quotaStorage.setItem(LEGACY_DESIGN_STORAGE_KEY, rawV0);
    const repository = new LocalStorageDesignRepository(quotaStorage);
    expect(repository.listDesigns()).toHaveLength(1);
    expect(quotaStorage.getItem(DESIGN_STORAGE_KEY)).toBeNull();
    expect(quotaStorage.getItem(LEGACY_DESIGN_STORAGE_KEY)).toBe(rawV0);
  });

  it("creates immutable child versions and restores history as a new version", () => {
    const storage = createStorage();
    const repository = new LocalStorageDesignRepository(storage);
    const v1 = repository.saveDesign(design());
    const v2 = repository.saveDesign(design({
      updatedAt: "2026-07-02T00:00:00.000Z",
      placedUnits: [...design().placedUnits, { id: "b", spaceUnitId: "arch-life-leisure", row: 10, col: 10, rotationDeg: 0 }]
    }));

    expect(v1.versionNumber).toBe(1);
    expect(v2.versionNumber).toBe(2);
    expect(v2.parentVersionId).toBe(v1.id);
    expect(repository.getVersion(v1.id)?.placedUnits).toHaveLength(1);

    const restored = repository.restoreVersion("design-v1", v1.id, "2026-07-03T00:00:00.000Z");
    expect(restored.versionNumber).toBe(3);
    expect(restored.source).toBe("restore");
    expect(restored.restoredFromVersionId).toBe(v1.id);
    expect(repository.listVersions("design-v1")).toHaveLength(3);
    expect(repository.getVersion(v1.id)?.placedUnits).toHaveLength(1);
  });

  it("persists working revisions and candidate review state", () => {
    const storage = createStorage();
    const repository = new LocalStorageDesignRepository(storage);
    const revision = repository.saveWorkingRevision({
      projectId: "dtwin-student-community",
      placedUnits: design().placedUnits
    });
    const candidate: CandidateLayout = {
      id: "candidate-1",
      projectId: "dtwin-student-community",
      title: "Candidate",
      source: "local-demo",
      baseRevisionId: revision.id,
      operations: [{ operation: { id: "candidate-operation-1", kind: "add", placement: { id: "candidate-placement-1", spaceUnitId: "arch-life-leisure", row: 11, col: 11, rotationDeg: 0 } } }],
      operationStatuses: { "candidate-operation-1": "pending" },
      status: "pending",
      createdAt: "2026-07-01T00:00:00.000Z",
      updatedAt: "2026-07-01T00:00:00.000Z"
    };
    repository.saveCandidate(candidate);
    const designRevision = repository.saveWorkingRevision({
      projectId: "dtwin-student-community",
      designId: "design-v1",
      placedUnits: [...design().placedUnits, { id: "design-unit", spaceUnitId: "arch-life-leisure", row: 10, col: 10, rotationDeg: 0 }]
    });


    const reloaded = new LocalStorageDesignRepository(storage);
    expect(reloaded.getLatestWorkingRevision("dtwin-student-community")?.id).toBe(designRevision.id);
    expect(reloaded.getLatestWorkingRevision("dtwin-student-community", "design-v1")?.id).toBe(designRevision.id);
    expect(reloaded.getLatestWorkingRevision("dtwin-student-community", "design-v1")?.placedUnits).toHaveLength(2);
    expect(reloaded.getActiveCandidate("dtwin-student-community")).toEqual({ ...candidate, coverageCompleteness: undefined, decisionProposalSnapshot: undefined });
  });

  it("upgrades missing analysisState with a fixed snapshot and deep-copies restore state", () => {
    const storage = createStorage();
    const rawEnvelope = {
      schemaVersion: "1.1.0",
      designs: [{
        id: "design-legacy-analysis",
        projectId: "dtwin-student-community",
        title: "Legacy",
        nickname: "Tester",
        currentVersionId: "version-legacy-analysis-1",
        origin: "migration",
        createdAt: "2026-07-01T00:00:00.000Z",
        updatedAt: "2026-07-01T00:00:00.000Z"
      }],
      versions: [{
        id: "version-legacy-analysis-1",
        designId: "design-legacy-analysis",
        versionNumber: 1,
        source: "migration",
        placedUnits: [],
        createdAt: "2026-07-01T00:00:00.000Z",
        schemaVersion: "1.1.0",
        projectVersion: "project-1",
        ruleSetVersion: "rules-1",
        simulationVersion: "simulation-1"
      }],
      workingRevisions: [{
        id: "revision-legacy-analysis",
        projectId: "dtwin-student-community",
        designId: "design-legacy-analysis",
        revisionNumber: 1,
        placedUnits: [],
        createdAt: "2026-07-01T00:00:00.000Z"
      }],
      candidates: [],
      migration: { attempted: true, migratedCount: 0, skippedCount: 0, issues: [] }
    };
    storage.setItem(DESIGN_STORAGE_KEY, JSON.stringify(rawEnvelope));

    const repository = new LocalStorageDesignRepository(storage);
    const version = repository.getVersion("version-legacy-analysis-1");
    const revision = repository.getLatestWorkingRevision("dtwin-student-community", "design-legacy-analysis");
    expect(version?.schemaVersion).toBe("1.2.0");
    expect(version?.analysisState).toEqual(LEGACY_ANALYSIS_STATE_V1_1);
    expect(revision?.analysisState).toEqual(LEGACY_ANALYSIS_STATE_V1_1);

    const mutable = repository.getVersion("version-legacy-analysis-1");
    mutable!.analysisState!.spatialAnalysisParameters.sunlight.azimuthDeg = 270;
    expect(repository.getVersion("version-legacy-analysis-1")?.analysisState?.spatialAnalysisParameters.sunlight.azimuthDeg).toBe(135);

    const restored = repository.restoreVersion("design-legacy-analysis", "version-legacy-analysis-1", "2026-07-02T00:00:00.000Z");
    expect(restored.analysisState).toEqual(LEGACY_ANALYSIS_STATE_V1_1);
    restored.analysisState!.spatialAnalysisParameters.wind.directionDeg = 90;
    expect(repository.getVersion("version-legacy-analysis-1")?.analysisState?.spatialAnalysisParameters.wind.directionDeg).toBe(315);
  });

  it("marks pre-1.3 Candidate goal coverage as legacy-limited without inventing goals", () => {
    const storage = createStorage();
    const operation = { id: "legacy-op", kind: "add" as const, placement: { id: "legacy-placement", spaceUnitId: "arch-study-knowledge", row: 1, col: 1, rotationDeg: 0 } };
    storage.setItem(DESIGN_STORAGE_KEY, JSON.stringify({
      schemaVersion: "1.2.0", designs: [], versions: [], workingRevisions: [],
      candidates: [{ id: "legacy-candidate", projectId: "dtwin-student-community", title: "Legacy", source: "ai", baseRevisionId: "legacy-revision", operationStatuses: { "legacy-op": "pending" }, operations: [{ operation }], status: "pending", createdAt: "2026-07-01T00:00:00.000Z", updatedAt: "2026-07-01T00:00:00.000Z" }],
      migration: { attempted: true, migratedCount: 0, skippedCount: 0, issues: [] }
    }));
    const candidate = new LocalStorageDesignRepository(storage).getActiveCandidate("dtwin-student-community");
    expect(candidate).toMatchObject({ id: "legacy-candidate", coverageCompleteness: "legacy-limited" });
    expect(candidate?.decisionProposalSnapshot).toBeUndefined();
  });

  it("loads a pre-P3 Candidate without provenance as undefined without inventing a state", () => {
    const storage = createStorage();
    const operation = { id: "legacy-op", kind: "add" as const, placement: { id: "legacy-placement", spaceUnitId: "arch-study-knowledge", row: 1, col: 1, rotationDeg: 0 } };
    storage.setItem(DESIGN_STORAGE_KEY, JSON.stringify({
      schemaVersion: "1.2.0", designs: [], versions: [], workingRevisions: [],
      candidates: [{ id: "pre-p3-candidate", projectId: "dtwin-student-community", title: "Legacy", source: "ai", baseRevisionId: "legacy-revision", operationStatuses: { "legacy-op": "pending" }, operations: [{ operation }], status: "pending", createdAt: "2026-07-01T00:00:00.000Z", updatedAt: "2026-07-01T00:00:00.000Z" }],
      migration: { attempted: true, migratedCount: 0, skippedCount: 0, issues: [] }
    }));
    const loaded = new LocalStorageDesignRepository(storage).getActiveCandidate("dtwin-student-community");
    expect(loaded?.id).toBe("pre-p3-candidate");
    expect(loaded?.generatedAgainstGoalSetVersionId).toBeUndefined();
  });

  it("round-trips generatedAgainstGoalSetVersionId through save and reload", () => {
    const storage = createStorage();
    const repository = new LocalStorageDesignRepository(storage);
    repository.saveCandidate(candidate({ id: "candidate-roundtrip", generatedAgainstGoalSetVersionId: "gsv-v4" }));

    const reloaded = new LocalStorageDesignRepository(storage);
    expect(reloaded.getActiveCandidate("dtwin-student-community")?.generatedAgainstGoalSetVersionId).toBe("gsv-v4");
  });

  it("preserves provenance through compare-and-swap with the same Candidate id", () => {
    const storage = createStorage();
    const repository = new LocalStorageDesignRepository(storage);
    repository.saveCandidate(candidate({ id: "candidate-cas", generatedAgainstGoalSetVersionId: "gsv-v3" }));

    const swapped = repository.compareAndSwapCandidate({
      candidateId: "candidate-cas",
      expectedUpdatedAt: "2026-07-01T00:00:00.000Z",
      expectedBaseRevisionId: "revision-1",
      candidate: candidate({
        id: "candidate-cas",
        generatedAgainstGoalSetVersionId: "gsv-v4",
        updatedAt: "2026-07-02T00:00:00.000Z"
      })
    });
    expect(swapped.generatedAgainstGoalSetVersionId).toBe("gsv-v4");

    const reloaded = new LocalStorageDesignRepository(storage);
    expect(reloaded.getActiveCandidate("dtwin-student-community")?.generatedAgainstGoalSetVersionId).toBe("gsv-v4");
  });

  it("keeps previous and next provenance after active Candidate replacement", () => {
    const storage = createStorage();
    const repository = new LocalStorageDesignRepository(storage);
    repository.saveCandidate(candidate({ id: "candidate-replace", generatedAgainstGoalSetVersionId: "gsv-v3" }));

    const result = repository.replaceActiveCandidate({
      currentCandidateId: "candidate-replace",
      expectedUpdatedAt: "2026-07-01T00:00:00.000Z",
      nextCandidate: candidate({
        id: "candidate-next",
        generatedAgainstGoalSetVersionId: "gsv-v4",
        updatedAt: "2026-07-02T00:00:00.000Z"
      })
    });
    expect(result.previous.generatedAgainstGoalSetVersionId).toBe("gsv-v3");
    expect(result.current.generatedAgainstGoalSetVersionId).toBe("gsv-v4");

    const reloaded = new LocalStorageDesignRepository(storage);
    expect(reloaded.getActiveCandidate("dtwin-student-community")?.id).toBe("candidate-next");
    expect(reloaded.getActiveCandidate("dtwin-student-community")?.generatedAgainstGoalSetVersionId).toBe("gsv-v4");

    const raw = JSON.parse(storage.getItem(DESIGN_STORAGE_KEY) ?? "{}");
    const persistedPrevious = (raw.candidates as CandidateLayout[]).find((item) => item.id === "candidate-replace");
    expect(persistedPrevious?.generatedAgainstGoalSetVersionId).toBe("gsv-v3");
  });

  it("writes provenance into the raw v1 envelope instead of stripping it", () => {
    const storage = createStorage();
    const repository = new LocalStorageDesignRepository(storage);
    repository.saveCandidate(candidate({ id: "candidate-provenance", generatedAgainstGoalSetVersionId: "gsv-v4" }));

    const raw = JSON.parse(storage.getItem(DESIGN_STORAGE_KEY) ?? "{}");
    const persisted = (raw.candidates as CandidateLayout[]).find((item) => item.id === "candidate-provenance");
    expect(persisted?.generatedAgainstGoalSetVersionId).toBe("gsv-v4");
  });
});
