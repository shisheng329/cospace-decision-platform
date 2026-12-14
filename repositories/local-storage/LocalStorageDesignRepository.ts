import { z } from "zod";
import type {
  CandidateLayout,
  Design,
  DesignMigrationDiagnostics,
  DesignStorageEnvelopeV1,
  DesignVersion,
  DesignVersionSource,
  DraftInstanceAllocator,
  WorkingLayoutRevision
} from "@/domain/design";
import type { DesignActor, SpatialAnalysisState } from "@/domain/design";
import type { DesignLayout, EvaluationResult, PlacedSpaceUnit } from "@/domain/types";
import {
  hydratePlacementInstanceNumbers,
  type PlacementNumberHydrationState
} from "@/engines/placement-code-engine";
import { canDeleteDesign } from "@/domain/design-permissions";
import { isActiveCandidate, isCandidateOptionEvaluationFresh, nextCandidateUpdatedAt } from "@/engines/candidate-layout-engine";
import type { prepareCandidateSave } from "@/engines/decision-engine/candidate-validation";
import { normalizeDecisionProposalSnapshot } from "@/engines/decision-engine/schema";
import { LocalStorageDesignActorRepository } from "./LocalStorageDesignActorRepository";


export const LEGACY_DESIGN_STORAGE_KEY = "cospace.design-layouts.v0";
export const DESIGN_STORAGE_KEY = "cospace.designs.v1";
export const DESIGN_SCHEMA_VERSION = "1.2.0";
export const LEGACY_ANALYSIS_STATE_V1_1: SpatialAnalysisState = {
  visibilityProbes: [],
  activeProbeId: undefined,
  spatialAnalysisParameters: {
    sunlight: { azimuthDeg: 135, elevationDeg: 42 },
    wind: { directionDeg: 315, referenceSpeed: 4 },
    visibility: { defaultEyeHeightM: 1.6 }
  }
};

const placementSchema = z.object({
  id: z.string().min(1),
  spaceUnitId: z.string().min(1),
  row: z.number().int(),
  col: z.number().int(),
  rotationDeg: z.number(),
  locked: z.boolean().optional(),
  instanceNumber: z.number().int().positive().optional()
});

const legacyDesignSchema = z.object({
  designId: z.string().min(1),
  projectId: z.string().min(1),
  title: z.string(),
  nickname: z.string(),
  role: z.enum(["student", "designer", "manager", "public", "other"]).optional(),
  placedUnits: z.array(placementSchema),
  nextInstanceNumberBySpaceUnitId: z.record(z.string(), z.number().int().positive()).optional(),
  evaluationResult: z.unknown().optional(),
  environmentLayers: z.unknown().optional(),
  scoreResult: z.unknown().optional(),
  simulationResult: z.unknown().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
  schemaVersion: z.string(),
  projectVersion: z.string(),
  ruleSetVersion: z.string(),
  simulationVersion: z.string()
}).passthrough();

const designSchema = z.object({
  id: z.string().min(1),
  projectId: z.string().min(1),
  title: z.string(),
  nickname: z.string(),
  role: z.enum(["student", "designer", "manager", "public", "other"]).optional(),
  currentVersionId: z.string().min(1),
  currentWorkingRevisionId: z.string().optional(),
  origin: z.enum(["local", "migration", "example", "system"]).optional(),
  ownerActorId: z.string().optional(),
  nextInstanceNumberBySpaceUnitId: z.record(z.string(), z.number().int().positive()).optional(),
  createdAt: z.string(),
  updatedAt: z.string()
});

const versionSchema = z.object({
  id: z.string().min(1),
  designId: z.string().min(1),
  versionNumber: z.number().int().positive(),
  parentVersionId: z.string().optional(),
  source: z.enum(["save", "migration", "restore", "candidate"]),
  restoredFromVersionId: z.string().optional(),
  placedUnits: z.array(placementSchema),
  analysisState: z.unknown().optional(),
  evaluationResult: z.unknown().optional(),
  environmentLayers: z.unknown().optional(),
  createdAt: z.string(),
  schemaVersion: z.enum(["1.0.0", "1.1.0", "1.2.0"]),
  projectVersion: z.string(),
  ruleSetVersion: z.string(),
  simulationVersion: z.string()
});

const revisionSchema = z.object({
  id: z.string().min(1),
  projectId: z.string().min(1),
  designId: z.string().optional(),
  baseVersionId: z.string().optional(),
  revisionNumber: z.number().int().positive(),
  placedUnits: z.array(placementSchema),
  instanceNumberSnapshot: z.record(z.string(), z.number().int().positive()).optional(),
  analysisState: z.unknown().optional(),
  createdAt: z.string()
});

const operationSchema = z.discriminatedUnion("kind", [
  z.object({ id: z.string(), kind: z.literal("add"), placement: placementSchema }),
  z.object({ id: z.string(), kind: z.literal("remove"), placement: placementSchema }),
  z.object({ id: z.string(), kind: z.literal("move"), before: placementSchema, after: placementSchema }),
  z.object({ id: z.string(), kind: z.literal("rotate"), before: placementSchema, after: placementSchema }),
  z.object({ id: z.string(), kind: z.literal("set-locked"), before: placementSchema, after: placementSchema })
]);

const candidateSchema = z.object({
  schemaVersion: z.literal("1.3.0").optional(),
  coverageCompleteness: z.enum(["complete", "legacy-limited"]).optional(),
  id: z.string().min(1),
  projectId: z.string().min(1),
  designId: z.string().optional(),
  title: z.string(),
  source: z.enum(["local-demo", "ai", "collaboration"]),
  baseRevisionId: z.string().min(1),
  baseLayoutFingerprint: z.string().optional(),
  baseContextFingerprint: z.string().optional(),
  lastAppliedRevisionId: z.string().optional(),
  operationStatuses: z.record(z.string(), z.enum(["pending", "accepted", "rejected", "invalid"])).optional(),
  operationStatusReasons: z.record(z.string(), z.string()).optional(),
  options: z.array(z.object({
    optionId: z.string().min(1),
    alternativeGroupId: z.string().min(1).optional(),
    title: z.string().min(1),
    operationIds: z.array(z.string().min(1)).min(1),
    rank: z.number().int().positive(),
    recommended: z.boolean(),
    evaluationRevisionId: z.string().min(1).optional(),
    evaluationContextFingerprint: z.string().min(1).optional(),
    goalSatisfaction: z.array(z.object({
      goalId: z.string().min(1),
      metricId: z.string().min(1),
      label: z.string().min(1),
      valueBasis: z.enum(["raw", "score", "analysis", "geometry"]),
      scope: z.enum(["global", "region"]),
      priority: z.enum(["primary", "secondary"]).optional(),
      support: z.enum(["drives-planning", "evaluation-only", "unsupported", "infeasible"]).optional(),
      unit: z.string(),
      before: z.number().finite().nullable(),
      after: z.number().finite().nullable(),
      delta: z.number().finite().nullable(),
      normalizedDelta: z.number().finite(),
      satisfied: z.boolean(),
      tradeoff: z.boolean()
    }).strict()),
    overallScoreDelta: z.number().finite().nullable(),
    summary: z.string().min(1)
  }).strict()).optional(),
  decisionProposalSnapshot: z.unknown().optional(),
  operations: z.array(z.object({
    operation: operationSchema,
    state: z.enum(["pending", "accepted", "rejected", "invalid"]).optional(),
    validationStatus: z.enum([
      "valid", "out_of_boundary", "blocked", "collision", "invalid_by_rule",
      "locked", "not_found", "already_exists", "stale_operation", "invalid_transaction"
    ]).optional()
  })),
  status: z.enum(["pending", "partially_accepted", "accepted", "rejected", "completed", "stale"]),
  createdAt: z.string(),
  updatedAt: z.string(),
  generatedAgainstGoalSetVersionId: z.string().optional()
});

const cleanupSchema = z.object({
  id: z.string().min(1),
  kind: z.literal("design-delete"),
  projectId: z.string().min(1),
  designId: z.string().min(1),
  storageKeys: z.array(z.string()),
  committedAt: z.string()
});

const envelopeSchema = z.object({
  schemaVersion: z.enum(["1.0.0", "1.1.0", "1.2.0"]),
  designs: z.array(designSchema),
  versions: z.array(versionSchema),
  workingRevisions: z.array(revisionSchema),
  draftInstanceAllocators: z.array(z.object({
    projectId: z.string().min(1),
    draftId: z.string().min(1),
    nextInstanceNumberBySpaceUnitId: z.record(z.string(), z.number().int().positive()),
    updatedAt: z.string()
  })).optional(),
  candidates: z.array(candidateSchema),
  pendingCleanup: z.array(cleanupSchema).optional(),
  migration: z.object({
    attempted: z.boolean(),
    migratedCount: z.number().int().nonnegative(),
    skippedCount: z.number().int().nonnegative(),
    issues: z.array(z.string())
  })
});

type ParsedEnvelope = z.infer<typeof envelopeSchema>;

function emptyEnvelope(): DesignStorageEnvelopeV1 {
  return {
    schemaVersion: DESIGN_SCHEMA_VERSION,
    designs: [],
    versions: [],
    workingRevisions: [],
    draftInstanceAllocators: [],
    candidates: [],
    pendingCleanup: [],
    migration: { attempted: false, migratedCount: 0, skippedCount: 0, issues: [] }
  };
}

const analysisStateSchema = z.object({
  visibilityProbes: z.array(z.object({
    id: z.string().min(1),
    name: z.string().min(1).optional(),
    row: z.number().int(),
    col: z.number().int(),
    eyeHeightM: z.number().finite(),
    headingDeg: z.number().finite(),
    horizontalFovDeg: z.number().finite(),
    maxDistanceM: z.number().finite(),
    status: z.enum(["valid", "invalid_occupied", "invalid_restricted", "invalid_outside"]).optional()
  })).max(10),
  activeProbeId: z.string().min(1).optional(),
  spatialAnalysisParameters: z.object({
    sunlight: z.object({ azimuthDeg: z.number().finite(), elevationDeg: z.number().finite() }),
    wind: z.object({ directionDeg: z.number().finite(), referenceSpeed: z.number().positive() }),
    visibility: z.object({ defaultEyeHeightM: z.number().positive() })
  })
});

function cloneAnalysisState(value: SpatialAnalysisState): SpatialAnalysisState {
  return {
    visibilityProbes: value.visibilityProbes.map((probe) => ({ ...probe })),
    activeProbeId: value.activeProbeId,
    spatialAnalysisParameters: {
      sunlight: { ...value.spatialAnalysisParameters.sunlight },
      wind: { ...value.spatialAnalysisParameters.wind },
      visibility: { ...value.spatialAnalysisParameters.visibility }
    }
  };
}

function normalizeAnalysisState(value: unknown): SpatialAnalysisState {
  const parsed = analysisStateSchema.safeParse(value);
  return cloneAnalysisState(parsed.success ? parsed.data : LEGACY_ANALYSIS_STATE_V1_1);
}
function clonePlacements(placedUnits: PlacedSpaceUnit[]) {
  return placedUnits.map((placement) => ({ ...placement }));
}

function normalizeProposalSnapshot(value: unknown): CandidateLayout["decisionProposalSnapshot"] {
  if (value === undefined) return undefined;
  try {
    return normalizeDecisionProposalSnapshot(value);
  } catch {
    return undefined;
  }
}

function validInstanceNumber(value: number | undefined): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0;
}

function mergeInstanceCounters(base: Record<string, number>, hint: Record<string, number> | undefined) {
  const merged = { ...base };
  Object.entries(hint ?? {}).forEach(([spaceUnitId, value]) => {
    if (validInstanceNumber(value)) merged[spaceUnitId] = Math.max(merged[spaceUnitId] ?? 1, value);
  });
  return merged;
}

function reconcileAuthoritativePlacements(
  placedUnits: PlacedSpaceUnit[],
  previousPlacedUnits: PlacedSpaceUnit[],
  baseCounter: Record<string, number>
) {
  const nextCounter = { ...baseCounter };
  const previousById = new Map(previousPlacedUnits.map((placement) => [placement.id, placement]));
  const reconciled = placedUnits.map((placement) => {
    const previous = previousById.get(placement.id);
    if (previous?.spaceUnitId === placement.spaceUnitId && validInstanceNumber(previous.instanceNumber)) {
      nextCounter[placement.spaceUnitId] = Math.max(nextCounter[placement.spaceUnitId] ?? 1, previous.instanceNumber + 1);
      return { ...placement, instanceNumber: previous.instanceNumber };
    }
    const instanceNumber = Math.max(1, nextCounter[placement.spaceUnitId] ?? 1);
    nextCounter[placement.spaceUnitId] = instanceNumber + 1;
    return { ...placement, instanceNumber };
  });
  return { placedUnits: reconciled, nextCounter };
}

function synchronizeAcceptedCandidateNumbers(candidate: CandidateLayout, placedUnits: PlacedSpaceUnit[]): CandidateLayout {
  const placements = new Map(placedUnits.map((placement) => [placement.id, placement]));
  return {
    ...candidate,
    operations: candidate.operations.map((entry) => {
      const status = candidate.operationStatuses?.[entry.operation.id] ?? entry.state;
      if (status !== "accepted") return entry;
      const operation = entry.operation;
      if (operation.kind === "add" || operation.kind === "remove") {
        const committed = placements.get(operation.placement.id);
        return committed ? { ...entry, operation: { ...operation, placement: { ...operation.placement, instanceNumber: committed.instanceNumber } } } : entry;
      }
      const committed = placements.get(operation.after.id);
      return committed ? { ...entry, operation: { ...operation, before: { ...operation.before, instanceNumber: committed.instanceNumber }, after: { ...operation.after, instanceNumber: committed.instanceNumber } } } : entry;
    })
  };
}
function normalizeTitle(title: string) {
  return title === "Untitled CoSpace layout" || /^\?{3,}$/.test(title) ? "\u672a\u547d\u540d\u65b9\u6848" : title;
}

function hydrateCandidate(
  candidate: CandidateLayout,
  initial: PlacementNumberHydrationState
): CandidateLayout {
  let state: PlacementNumberHydrationState = {
    nextBySpaceUnitId: { ...initial.nextBySpaceUnitId },
    numberByPlacementId: { ...initial.numberByPlacementId }
  };
  const hydrate = (placement: PlacedSpaceUnit) => {
    const result = hydratePlacementInstanceNumbers([placement], state);
    state = result.state;
    return result.placedUnits[0];
  };
  return {
    ...candidate,
    operations: candidate.operations.map((entry) => {
      const operation = entry.operation;
      // An unaccepted add is only a preview. Reading it must not advance the
      // formal allocator or assign the next number to every alternative.
      if (operation.kind === "add" && candidate.operationStatuses?.[operation.id] !== "accepted") return entry;
      if (operation.kind === "add" || operation.kind === "remove") {
        return { ...entry, operation: { ...operation, placement: hydrate(operation.placement) } };
      }
      return {
        ...entry,
        operation: {
          ...operation,
          before: hydrate(operation.before),
          after: hydrate(operation.after)
        }
      };
    })
  };
}

function upgradeEnvelope(parsed: ParsedEnvelope, actorId?: string): DesignStorageEnvelopeV1 {
  const versions = parsed.versions.map((version) => ({
    ...version,
    placedUnits: clonePlacements(version.placedUnits),
    analysisState: normalizeAnalysisState(version.analysisState)
  })) as DesignVersion[];
  const workingRevisions = parsed.workingRevisions.map((revision) => ({
    ...revision,
    placedUnits: clonePlacements(revision.placedUnits),
    instanceNumberSnapshot: revision.instanceNumberSnapshot ? { ...revision.instanceNumberSnapshot } : undefined,
    analysisState: normalizeAnalysisState(revision.analysisState)
  })) as WorkingLayoutRevision[];
  const candidates = parsed.candidates.map((candidate) => {
    const operationStatuses = Object.fromEntries(candidate.operations.map((entry) => [entry.operation.id, candidate.operationStatuses?.[entry.operation.id] ?? entry.state ?? "invalid"]));
    const snapshot = normalizeProposalSnapshot(candidate.decisionProposalSnapshot);
    return {
      ...candidate,
      coverageCompleteness: candidate.coverageCompleteness ?? (candidate.source === "ai" ? snapshot?.schemaVersion === "1.3.0" ? "complete" : "legacy-limited" : undefined),
      ...(candidate.operations.length > 0 || candidate.operationStatuses ? { operationStatuses } : {}),
      decisionProposalSnapshot: snapshot,
      operations: candidate.operations.map((entry) => ({ ...entry, operation: { ...entry.operation } }))
    };
  }) as CandidateLayout[];
  const designs = parsed.designs.map((rawDesign): Design => {
    let state: PlacementNumberHydrationState = {
      nextBySpaceUnitId: { ...(rawDesign.nextInstanceNumberBySpaceUnitId ?? {}) },
      numberByPlacementId: {}
    };
    versions
      .filter((version) => version.designId === rawDesign.id)
      .sort((left, right) => left.versionNumber - right.versionNumber || left.id.localeCompare(right.id))
      .forEach((version) => {
        const result = hydratePlacementInstanceNumbers(version.placedUnits, state);
        version.placedUnits = result.placedUnits;
        version.schemaVersion = DESIGN_SCHEMA_VERSION;
        state = result.state;
      });
    workingRevisions
      .filter((revision) => revision.designId === rawDesign.id)
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id))
      .forEach((revision) => {
        const result = hydratePlacementInstanceNumbers(revision.placedUnits, state);
        revision.placedUnits = result.placedUnits;
        state = result.state;
      });
    candidates.forEach((candidate, index) => {
      if (candidate.designId === rawDesign.id) candidates[index] = hydrateCandidate(candidate, state);
    });
    return {
      ...rawDesign,
      ownerActorId: rawDesign.ownerActorId ?? actorId,
      title: normalizeTitle(rawDesign.title),
      origin: rawDesign.origin ?? "local",
      nextInstanceNumberBySpaceUnitId: state.nextBySpaceUnitId
    };
  });
  const migration: DesignMigrationDiagnostics = {
    ...parsed.migration,
    issues: [...parsed.migration.issues]
  };
  const recoveryMarkerPrefix = "Recovered allocator authority for design ";
  const alreadyRecovered = new Set(migration.issues.filter((issue) => issue.startsWith(recoveryMarkerPrefix)).map((issue) => issue.slice(recoveryMarkerPrefix.length)));
  const recoveredCounters = new Map<string, Record<string, number>>();
  const recoveredDesigns = designs.map((design) => {
    if (alreadyRecovered.has(design.id)) {
      recoveredCounters.set(design.id, { ...design.nextInstanceNumberBySpaceUnitId });
      return design;
    }
    const safeCounter = { ...design.nextInstanceNumberBySpaceUnitId };
    const mergeNumber = (spaceUnitId: string, value: number | undefined) => {
      if (typeof value === "number" && Number.isInteger(value) && value > 0) safeCounter[spaceUnitId] = Math.max(safeCounter[spaceUnitId] ?? 1, value);
    };
    versions.filter((version) => version.designId === design.id).forEach((version) => version.placedUnits.forEach((placement) => mergeNumber(placement.spaceUnitId, placement.instanceNumber === undefined ? undefined : placement.instanceNumber + 1)));
    workingRevisions.filter((revision) => revision.designId === design.id).forEach((revision) => {
      Object.entries(revision.instanceNumberSnapshot ?? {}).forEach(([spaceUnitId, value]) => mergeNumber(spaceUnitId, value));
      revision.placedUnits.forEach((placement) => mergeNumber(placement.spaceUnitId, placement.instanceNumber === undefined ? undefined : placement.instanceNumber + 1));
    });
    candidates.filter((candidate) => candidate.designId === design.id).forEach((candidate) => candidate.operations.forEach((entry) => {
      if (entry.operation.kind === "add" && candidate.operationStatuses?.[entry.operation.id] !== "accepted") return;
      const placement = entry.operation.kind === "move" || entry.operation.kind === "rotate" || entry.operation.kind === "set-locked" ? entry.operation.after : entry.operation.placement;
      mergeNumber(placement.spaceUnitId, placement.instanceNumber === undefined ? undefined : placement.instanceNumber + 1);
    }));
    const changed = JSON.stringify(safeCounter) !== JSON.stringify(design.nextInstanceNumberBySpaceUnitId);
    if (changed) {
      migration.migratedCount += 1;
      migration.issues.push(`${recoveryMarkerPrefix}${design.id}`);
    }
    recoveredCounters.set(design.id, safeCounter);
    return changed ? { ...design, nextInstanceNumberBySpaceUnitId: safeCounter } : design;
  });
  const recoveredWorkingRevisions = workingRevisions.map((revision) => {
    const counter = revision.designId ? recoveredCounters.get(revision.designId) : undefined;
    return counter ? { ...revision, instanceNumberSnapshot: { ...counter } } : revision;
  });
  return {
    schemaVersion: DESIGN_SCHEMA_VERSION,
    designs: recoveredDesigns,
    versions,
    workingRevisions: recoveredWorkingRevisions,
    draftInstanceAllocators: (parsed.draftInstanceAllocators ?? []).map((allocator) => ({ ...allocator, nextInstanceNumberBySpaceUnitId: { ...allocator.nextInstanceNumberBySpaceUnitId } })),
    candidates,
    pendingCleanup: parsed.pendingCleanup ?? [],
    migration
  };
}
function isPlatformV2Evaluation(value: unknown): value is EvaluationResult {
  return Boolean(value
    && typeof value === "object"
    && "formulaVersion" in value
    && value.formulaVersion === "platform_v2"
    && "dimensions" in value
    && Array.isArray(value.dimensions));
}
function resolveStorage(explicit?: Storage) {
  if (explicit) return explicit;
  return typeof window === "undefined" ? undefined : window.localStorage;
}

export class DesignRevisionConflictError extends Error {
  readonly code = "DESIGN_REVISION_CONFLICT" as const;
  constructor(message = "The working revision changed in another Studio tab.") {
    super(message);
    this.name = "DesignRevisionConflictError";
  }
}

export type CoordinatedWorkingCommitInput = {
  projectId: string;
  designId?: string;
  expectedRevisionId?: string;
  restoreVersionId?: string;
  revision: Omit<WorkingLayoutRevision, "revisionNumber">;
  nextInstanceNumberBySpaceUnitId: Record<string, number>;
  draftId?: string;
  candidate?: CandidateLayout;
  expectedCandidateUpdatedAt?: string;
};

export type CoordinatedWorkingCommitResult = {
  revision: WorkingLayoutRevision;
  candidate?: CandidateLayout;
  nextInstanceNumberBySpaceUnitId: Record<string, number>;
};

export class LocalStorageDesignRepository {
  private cachedEnvelope?: DesignStorageEnvelopeV1;

  constructor(private readonly explicitStorage?: Storage) {}
  invalidateCache() {
    this.cachedEnvelope = undefined;
  }


  private retryPendingCleanup(envelope: DesignStorageEnvelopeV1, storage: Storage) {
    if (envelope.pendingCleanup.length === 0) return envelope;
    const completed = new Set<string>();
    envelope.pendingCleanup.forEach((cleanup) => {
      try {
        cleanup.storageKeys.forEach((key) => storage.removeItem(key));
        completed.add(cleanup.id);
      } catch {
        // Keep the marker so the next repository initialization retries cleanup.
      }
    });
    if (completed.size === 0) return envelope;
    const next = { ...envelope, pendingCleanup: envelope.pendingCleanup.filter((item) => !completed.has(item.id)) };
    storage.setItem(DESIGN_STORAGE_KEY, JSON.stringify(next));
    this.cachedEnvelope = next;
    return next;
  }

  private readEnvelope(): DesignStorageEnvelopeV1 {
    const storage = resolveStorage(this.explicitStorage);
    if (!storage) return this.cachedEnvelope ?? emptyEnvelope();
    const rawV1 = storage.getItem(DESIGN_STORAGE_KEY);
    if (rawV1) {
      try {
        const parsed = envelopeSchema.safeParse(JSON.parse(rawV1));
        if (parsed.success) {
          const actorId = new LocalStorageDesignActorRepository(storage).getCurrentActor().id;
          const upgraded = upgradeEnvelope(parsed.data, actorId);
          if (rawV1 !== JSON.stringify(upgraded)) {
            try {
              storage.setItem(DESIGN_STORAGE_KEY, JSON.stringify(upgraded));
              this.cachedEnvelope = upgraded;
            } catch {
              return upgraded;
            }
          } else {
            this.cachedEnvelope = upgraded;
          }
          return this.retryPendingCleanup(upgraded, storage);
        }
      } catch {
        // Preserve invalid v1 data and attempt recovery from the untouched v0 key.
      }
      return this.cachedEnvelope ?? this.migrateLegacy(storage);
    }
    if (this.cachedEnvelope) return this.cachedEnvelope;
    const migrated = this.migrateLegacy(storage);
    try {
      storage.setItem(DESIGN_STORAGE_KEY, JSON.stringify(migrated));
      this.cachedEnvelope = migrated;
    } catch {
      // v0 remains untouched and the cache is deliberately not advanced.
    }
    return migrated;
  }

  private writeEnvelope(envelope: DesignStorageEnvelopeV1) {
    const storage = resolveStorage(this.explicitStorage);
    const actorId = new LocalStorageDesignActorRepository(storage).getCurrentActor().id;
    const validated = upgradeEnvelope(envelopeSchema.parse(envelope), actorId);
    if (storage) storage.setItem(DESIGN_STORAGE_KEY, JSON.stringify(validated));
    this.cachedEnvelope = validated;
  }

  private migrateLegacy(storage: Storage): DesignStorageEnvelopeV1 {
    const raw = storage.getItem(LEGACY_DESIGN_STORAGE_KEY);
    if (!raw) return emptyEnvelope();
    const diagnostics: DesignMigrationDiagnostics = {
      attempted: true,
      migratedCount: 0,
      skippedCount: 0,
      issues: []
    };
    let records: unknown[];
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) {
        diagnostics.skippedCount = 1;
        diagnostics.issues.push("Legacy root is not an array.");
        return { ...emptyEnvelope(), migration: diagnostics };
      }
      records = parsed;
    } catch {
      diagnostics.skippedCount = 1;
      diagnostics.issues.push("Legacy JSON is invalid.");
      return { ...emptyEnvelope(), migration: diagnostics };
    }

    const envelope = { ...emptyEnvelope(), migration: diagnostics };
    const seen = new Set<string>();
    records.forEach((record, index) => {
      const parsed = legacyDesignSchema.safeParse(record);
      if (!parsed.success || seen.has(parsed.success ? parsed.data.designId : "")) {
        diagnostics.skippedCount += 1;
        diagnostics.issues.push(`Skipped legacy record ${index}.`);
        return;
      }
      const legacy = parsed.data as DesignLayout;
      seen.add(legacy.designId);
      const versionId = `version-${legacy.designId}-1`;
      const hydrated = hydratePlacementInstanceNumbers(legacy.placedUnits, {
        nextBySpaceUnitId: legacy.nextInstanceNumberBySpaceUnitId ?? {}
      });
      envelope.designs.push({
        id: legacy.designId,
        projectId: legacy.projectId,
        ownerActorId: new LocalStorageDesignActorRepository(storage).getCurrentActor().id,
        title: normalizeTitle(legacy.title),
        nickname: legacy.nickname,
        role: legacy.role,
        currentVersionId: versionId,
        origin: "migration",
        nextInstanceNumberBySpaceUnitId: hydrated.state.nextBySpaceUnitId,
        createdAt: legacy.createdAt,
        updatedAt: legacy.updatedAt
      });
      envelope.versions.push({
        id: versionId,
        designId: legacy.designId,
        versionNumber: 1,
        source: "migration",
        placedUnits: hydrated.placedUnits,
        evaluationResult: isPlatformV2Evaluation(legacy.evaluationResult) ? legacy.evaluationResult : undefined,
        environmentLayers: isPlatformV2Evaluation(legacy.evaluationResult) ? legacy.environmentLayers : undefined,
        analysisState: cloneAnalysisState(LEGACY_ANALYSIS_STATE_V1_1),
        createdAt: legacy.updatedAt,
        schemaVersion: DESIGN_SCHEMA_VERSION,
        projectVersion: legacy.projectVersion,
        ruleSetVersion: legacy.ruleSetVersion,
        simulationVersion: legacy.simulationVersion
      });
      diagnostics.migratedCount += 1;
    });
    return envelope;
  }

  getMigrationDiagnostics() {
    return this.readEnvelope().migration;
  }

  listDesignRecords(projectId?: string): Design[] {
    const records = this.readEnvelope().designs;
    return (projectId ? records.filter((design) => design.projectId === projectId) : records)
      .map((design) => ({
        ...design,
        nextInstanceNumberBySpaceUnitId: { ...design.nextInstanceNumberBySpaceUnitId }
      }));
  }

  getDesignRecord(designId: string) {
    return this.listDesignRecords().find((design) => design.id === designId);
  }

  listVersions(designId: string): DesignVersion[] {
    return this.readEnvelope().versions
      .filter((version) => version.designId === designId)
      .sort((left, right) => right.versionNumber - left.versionNumber)
      .map((version) => ({ ...version, placedUnits: clonePlacements(version.placedUnits), analysisState: cloneAnalysisState(version.analysisState ?? LEGACY_ANALYSIS_STATE_V1_1) }));
  }

  getVersion(versionId: string) {
    const version = this.readEnvelope().versions.find((candidate) => candidate.id === versionId);
    return version ? { ...version, placedUnits: clonePlacements(version.placedUnits), analysisState: cloneAnalysisState(version.analysisState ?? LEGACY_ANALYSIS_STATE_V1_1) } : undefined;
  }

  listDesignSnapshots(projectId?: string) {
    const { designs, versions } = this.readEnvelope();
    const byDesign = new Map<string, DesignVersion[]>();
    for (const version of versions) {
      const group = byDesign.get(version.designId) ?? [];
      group.push(version);
      byDesign.set(version.designId, group);
    }
    return designs.flatMap(design => {
      if (projectId && design.projectId !== projectId) return [];
      const history = byDesign.get(design.id) ?? [];
      const current = history.find(version => version.id === design.currentVersionId);
      if (!current) return [];
      return [{
        record: { ...design, nextInstanceNumberBySpaceUnitId: { ...design.nextInstanceNumberBySpaceUnitId } },
        layout: this.toLegacyLayout(design, current),
        versions: history.sort((a, b) => b.versionNumber - a.versionNumber).map(version => ({
          ...version, placedUnits: clonePlacements(version.placedUnits),
          analysisState: cloneAnalysisState(version.analysisState ?? LEGACY_ANALYSIS_STATE_V1_1)
        }))
      }];
    });
  }

  listDesigns(projectId?: string): DesignLayout[] {
    const { designs, versions } = this.readEnvelope();
    const byId = new Map(versions.map(version => [version.id, version]));
    return designs.flatMap(design => {
      const current = byId.get(design.currentVersionId);
      return current && current.designId === design.id && (!projectId || projectId === design.projectId)
        ? [this.toLegacyLayout(design, current)] : [];
    });
  }

  getDesign(designId: string) {
    const { designs, versions } = this.readEnvelope();
    const design = designs.find(item => item.id === designId);
    const version = versions.find(item => item.id === design?.currentVersionId && item.designId === designId);
    return design && version ? this.toLegacyLayout(design, version) : undefined;
  }

  private toLegacyLayout(design: Design, version: DesignVersion): DesignLayout {
    return {
      designId: design.id,
      projectId: design.projectId,
      title: design.title,
      nickname: design.nickname,
      role: design.role,
      nextInstanceNumberBySpaceUnitId: { ...design.nextInstanceNumberBySpaceUnitId },
      placedUnits: clonePlacements(version.placedUnits),
      evaluationResult: version.evaluationResult,
      environmentLayers: version.environmentLayers,
      analysisState: cloneAnalysisState(version.analysisState ?? LEGACY_ANALYSIS_STATE_V1_1),
      createdAt: design.createdAt,
      updatedAt: design.updatedAt,
      schemaVersion: version.schemaVersion,
      projectVersion: version.projectVersion,
      ruleSetVersion: version.ruleSetVersion,
      simulationVersion: version.simulationVersion
    };
  }

  getSpaceUnitReferenceSummary(projectId: string, spaceUnitId: string) {
    const references = this.listDesigns(projectId)
      .map((design) => design.placedUnits.filter((unit) => unit.spaceUnitId === spaceUnitId).length)
      .filter((count) => count > 0);
    return {
      designCount: references.length,
      instanceCount: references.reduce((total, count) => total + count, 0)
    };
  }

  saveDesign(design: DesignLayout, source: DesignVersionSource = "save", restoredFromVersionId?: string): DesignVersion {
    const envelope = this.readEnvelope();
    const existing = envelope.designs.find((item) => item.id === design.designId);
    const versions = envelope.versions.filter((version) => version.designId === design.designId);
    const versionNumber = versions.reduce((max, version) => Math.max(max, version.versionNumber), 0) + 1;
    const versionId = `version-${design.designId}-${versionNumber}-${Date.now()}`;
    const draftAllocator = existing
      ? undefined
      : envelope.draftInstanceAllocators.find((allocator) => allocator.projectId === design.projectId && (allocator.draftId === design.designId || allocator.draftId === design.projectId));
    const currentCounter = existing
      ? { ...(existing?.nextInstanceNumberBySpaceUnitId ?? {}) }
      : mergeInstanceCounters(draftAllocator?.nextInstanceNumberBySpaceUnitId ?? {}, design.nextInstanceNumberBySpaceUnitId);
    const previousRevision = existing
      ? this.getLatestWorkingRevision(design.projectId, design.designId)
      : envelope.workingRevisions
        .filter((revision) => revision.projectId === design.projectId && revision.designId === undefined)
        .sort((left, right) => right.revisionNumber - left.revisionNumber || right.createdAt.localeCompare(left.createdAt))[0];
    const reconciled = reconcileAuthoritativePlacements(design.placedUnits, previousRevision?.placedUnits ?? [], currentCounter);
    const hydrated = { placedUnits: reconciled.placedUnits };
    const nextCounter = reconciled.nextCounter;

    const version: DesignVersion = {
      id: versionId,
      designId: design.designId,
      versionNumber,
      parentVersionId: existing?.currentVersionId,
      source,
      restoredFromVersionId,
      placedUnits: hydrated.placedUnits,
      evaluationResult: design.evaluationResult,
      environmentLayers: design.environmentLayers,
      analysisState: cloneAnalysisState(design.analysisState ?? LEGACY_ANALYSIS_STATE_V1_1),
      createdAt: design.updatedAt,
      schemaVersion: DESIGN_SCHEMA_VERSION,
      projectVersion: design.projectVersion,
      ruleSetVersion: design.ruleSetVersion,
      simulationVersion: design.simulationVersion
    };
    const record: Design = {
      id: design.designId,
      projectId: design.projectId,
      title: normalizeTitle(design.title),
      nickname: design.nickname,
      role: design.role,
      currentVersionId: versionId,
      currentWorkingRevisionId: existing?.currentWorkingRevisionId,
      origin: existing?.origin ?? "local",
      ownerActorId: existing?.ownerActorId,
      nextInstanceNumberBySpaceUnitId: nextCounter,
      createdAt: existing?.createdAt ?? design.createdAt,
      updatedAt: design.updatedAt
    };
    this.writeEnvelope({
      ...envelope,
      designs: existing
        ? envelope.designs.map((item) => item.id === record.id ? record : item)
        : [record, ...envelope.designs],
      versions: [...envelope.versions, version],
      draftInstanceAllocators: existing
        ? envelope.draftInstanceAllocators
        : envelope.draftInstanceAllocators.filter((allocator) => allocator !== draftAllocator)
    });
    return version;
  }

  saveDesignWithWorkingRevision(
    design: DesignLayout,
    revisionInput: Omit<WorkingLayoutRevision, "id" | "revisionNumber" | "createdAt"> & { id?: string; createdAt?: string },
    source: DesignVersionSource = "save",
    review?: Awaited<ReturnType<typeof prepareCandidateSave>>
  ) {
    const envelope = this.readEnvelope();
    const existing = envelope.designs.find((item) => item.id === design.designId);
    if (existing && existing.projectId !== design.projectId) throw new Error("Design belongs to another project.");
    const versions = envelope.versions.filter((version) => version.designId === design.designId);
    const versionNumber = versions.reduce((max, version) => Math.max(max, version.versionNumber), 0) + 1;
    const versionId = `version-${design.designId}-${versionNumber}-${Date.now()}`;
    const draftAllocator = existing
      ? undefined
      : envelope.draftInstanceAllocators.find((allocator) => allocator.projectId === design.projectId && (allocator.draftId === design.designId || allocator.draftId === design.projectId));
    const currentCounter = existing
      ? { ...existing.nextInstanceNumberBySpaceUnitId }
      : mergeInstanceCounters(draftAllocator?.nextInstanceNumberBySpaceUnitId ?? {}, design.nextInstanceNumberBySpaceUnitId);
    const previousRevision = existing
      ? this.getLatestWorkingRevision(design.projectId, design.designId)
      : envelope.workingRevisions
        .filter((revision) => revision.projectId === design.projectId && revision.designId === undefined)
        .sort((left, right) => right.revisionNumber - left.revisionNumber || right.createdAt.localeCompare(left.createdAt))[0];
    const reconciled = reconcileAuthoritativePlacements(design.placedUnits, previousRevision?.placedUnits ?? [], currentCounter);
    const hydrated = { placedUnits: reconciled.placedUnits };
    const nextCounter = reconciled.nextCounter;
    const now = revisionInput.createdAt ?? design.updatedAt;
    let savedCandidate: CandidateLayout | undefined;
    if (review) {
      const current = envelope.candidates.find(item => item.id === review.candidateId);
      if (!isActiveCandidate(current) || current.projectId !== design.projectId
        || existing?.id !== review.expectedDesignId || current.designId !== review.expectedDesignId
        || review.designId !== design.designId || review.revisionId !== revisionInput.id
        || previousRevision?.id !== review.expectedRevisionId || current.updatedAt !== review.expectedUpdatedAt
        || current.baseRevisionId !== review.expectedRevisionId
        || envelope.workingRevisions.some(item => item.id === review.revisionId)
        || hydrated.placedUnits.some((item, index) => item.instanceNumber !== design.placedUnits[index].instanceNumber)) {
        throw new DesignRevisionConflictError("The review or working layout changed before saving.");
      }
      // Keep the original proposal snapshot as provenance. Only a still-fresh
      // option can retain its evaluation across an identity-only save.
      const updatedAt = nextCandidateUpdatedAt(current.updatedAt);
      const fingerprints = review.fingerprints;
      savedCandidate = fingerprints ? {
        ...current, ...fingerprints, designId: review.designId, baseRevisionId: review.revisionId, updatedAt,
        options: current.options?.map(option => isCandidateOptionEvaluationFresh(current, option)
          ? { ...option, evaluationRevisionId: review.revisionId, evaluationContextFingerprint: fingerprints.baseContextFingerprint }
          : option)
      } : { ...current, status: "stale", updatedAt };
    }
    const version: DesignVersion = {
      id: versionId,
      designId: design.designId,
      versionNumber,
      parentVersionId: existing?.currentVersionId,
      source,
      placedUnits: hydrated.placedUnits,
      evaluationResult: design.evaluationResult,
      environmentLayers: design.environmentLayers,
      analysisState: cloneAnalysisState(design.analysisState ?? LEGACY_ANALYSIS_STATE_V1_1),
      createdAt: design.updatedAt,
      schemaVersion: DESIGN_SCHEMA_VERSION,
      projectVersion: design.projectVersion,
      ruleSetVersion: design.ruleSetVersion,
      simulationVersion: design.simulationVersion
    };
    const matchingRevisions = envelope.workingRevisions.filter((revision) => revision.projectId === design.projectId && revision.designId === design.designId);
    const revision: WorkingLayoutRevision = {
      ...revisionInput,
      id: revisionInput.id ?? `revision-${design.projectId}-${design.designId}-${Date.now()}-${Math.round(Math.random() * 10000)}`,
      projectId: design.projectId,
      designId: design.designId,
      baseVersionId: version.id,
      revisionNumber: matchingRevisions.reduce((max, item) => Math.max(max, item.revisionNumber), 0) + 1,
      placedUnits: clonePlacements(hydrated.placedUnits),
      instanceNumberSnapshot: { ...nextCounter },
      analysisState: cloneAnalysisState(revisionInput.analysisState ?? design.analysisState ?? LEGACY_ANALYSIS_STATE_V1_1),
      createdAt: now
    };
    const record: Design = {
      id: design.designId,
      projectId: design.projectId,
      title: normalizeTitle(design.title),
      nickname: design.nickname,
      role: design.role,
      currentVersionId: version.id,
      currentWorkingRevisionId: revision.id,
      origin: existing?.origin ?? "local",
      ownerActorId: existing?.ownerActorId,
      nextInstanceNumberBySpaceUnitId: nextCounter,
      createdAt: existing?.createdAt ?? design.createdAt,
      updatedAt: design.updatedAt
    };
    this.writeEnvelope({
      ...envelope,
      designs: existing
        ? envelope.designs.map((item) => item.id === record.id ? record : item)
        : [record, ...envelope.designs],
      versions: [...envelope.versions, version],
      workingRevisions: [...envelope.workingRevisions, revision],
      candidates: envelope.candidates.map(item => savedCandidate?.id === item.id ? savedCandidate : item),
      draftInstanceAllocators: existing
        ? envelope.draftInstanceAllocators
        : envelope.draftInstanceAllocators.filter((allocator) => allocator !== draftAllocator)
    });
    return { version, revision, candidate: savedCandidate };
  }

  restoreVersion(designId: string, versionId: string, updatedAt = new Date().toISOString()) {
    const design = this.getDesignRecord(designId);
    const source = this.getVersion(versionId);
    if (!design || !source || source.designId !== designId) throw new Error("Design version not found.");
    return this.saveDesign({
      designId: design.id,
      projectId: design.projectId,
      title: design.title,
      nickname: design.nickname,
      role: design.role,
      placedUnits: source.placedUnits,
      nextInstanceNumberBySpaceUnitId: design.nextInstanceNumberBySpaceUnitId,
      evaluationResult: source.evaluationResult,
      environmentLayers: source.environmentLayers,
      analysisState: cloneAnalysisState(source.analysisState ?? LEGACY_ANALYSIS_STATE_V1_1),
      createdAt: design.createdAt,
      updatedAt,
      schemaVersion: DESIGN_SCHEMA_VERSION,
      projectVersion: source.projectVersion,
      ruleSetVersion: source.ruleSetVersion,
      simulationVersion: source.simulationVersion
    }, "restore", source.id);
  }

  deleteDesign(designId: string, actor?: DesignActor) {
    const envelope = this.readEnvelope();
    const design = envelope.designs.find((item) => item.id === designId);
    if (!design) return { ok: false as const, reason: "not_found" as const };
    const currentActor = actor ?? new LocalStorageDesignActorRepository(resolveStorage(this.explicitStorage)).getCurrentActor();
    if (!canDeleteDesign(design, currentActor)) {
      return { ok: false as const, reason: "forbidden" as const };
    }
    const cleanup = {
      id: `cleanup-${designId}-${Date.now()}`,
      kind: "design-delete" as const,
      projectId: design.projectId,
      designId,
      storageKeys: [`cospace.design-analysis.${designId}.v1`, `cospace.design-workspace.${designId}.v1`],
      committedAt: new Date().toISOString()
    };
    const committed: DesignStorageEnvelopeV1 = {
      ...envelope,
      designs: envelope.designs.filter((design) => design.id !== designId),
      versions: envelope.versions.filter((version) => version.designId !== designId),
      workingRevisions: envelope.workingRevisions.filter((revision) => revision.designId !== designId),
      candidates: envelope.candidates.filter((candidate) => candidate.designId !== designId),
      pendingCleanup: [...envelope.pendingCleanup, cleanup]
    };
    this.writeEnvelope(committed);
    try {
      const storage = resolveStorage(this.explicitStorage);
      cleanup.storageKeys.forEach((key) => storage?.removeItem(key));
      this.writeEnvelope({ ...committed, pendingCleanup: committed.pendingCleanup.filter((item) => item.id !== cleanup.id) });
      return { ok: true as const, cleanupPending: false };
    } catch {
      return { ok: true as const, cleanupPending: true };
    }
  }

  commitWorkingLayout(input: CoordinatedWorkingCommitInput): CoordinatedWorkingCommitResult {
    const storage = resolveStorage(this.explicitStorage);
    const envelope = this.readEnvelope();
    const matching = envelope.workingRevisions.filter((revision) => revision.projectId === input.projectId && revision.designId === input.designId);
    const latest = [...matching].sort((left, right) => right.revisionNumber - left.revisionNumber || right.createdAt.localeCompare(left.createdAt))[0];
    if (storage && input.expectedRevisionId !== undefined && latest?.id !== input.expectedRevisionId) throw new DesignRevisionConflictError();
    if (envelope.workingRevisions.some((revision) => revision.id === input.revision.id)) throw new DesignRevisionConflictError("The working revision identity is already in use.");
    const existingDesign = input.designId ? envelope.designs.find((design) => design.id === input.designId) : undefined;
    const draftId = input.draftId ?? input.projectId;
    const existingDraft = envelope.draftInstanceAllocators.find((allocator) => allocator.projectId === input.projectId && allocator.draftId === draftId);
    if (storage && input.expectedCandidateUpdatedAt !== undefined) {
      const candidate = envelope.candidates.find((item) => item.id === input.candidate?.id);
      if (!candidate || candidate.updatedAt !== input.expectedCandidateUpdatedAt) throw new DesignRevisionConflictError("The candidate changed in another Studio tab.");
    }
    const storedCounter = existingDesign?.nextInstanceNumberBySpaceUnitId ?? existingDraft?.nextInstanceNumberBySpaceUnitId ?? {};
    const hintedCounter = existingDesign ? { ...storedCounter } : mergeInstanceCounters(storedCounter, input.nextInstanceNumberBySpaceUnitId);
    const source = input.restoreVersionId === undefined ? undefined : envelope.versions.find(version =>
      version.id === input.restoreVersionId && version.designId === input.designId);
    if (input.restoreVersionId !== undefined && (!source || existingDesign?.projectId !== input.projectId)) {
      throw new DesignRevisionConflictError("The selected version no longer belongs to this design.");
    }
    const reconciled = reconcileAuthoritativePlacements(source?.placedUnits ?? input.revision.placedUnits, latest?.placedUnits ?? [], hintedCounter);
    const revisionNumber = matching.reduce((max, revision) => Math.max(max, revision.revisionNumber), 0) + 1;
    const revision: WorkingLayoutRevision = {
      ...input.revision,
      revisionNumber,
      placedUnits: clonePlacements(reconciled.placedUnits),
      instanceNumberSnapshot: { ...reconciled.nextCounter },
      analysisState: cloneAnalysisState((source ? source.analysisState : input.revision.analysisState) ?? LEGACY_ANALYSIS_STATE_V1_1)
    };
    // A restore must publish its immutable version, working revision and candidate state in one write.
    let versions = envelope.versions;
    if (source && existingDesign) {
      const versionNumber = versions.reduce((max, item) => item.designId === source.designId ? Math.max(max, item.versionNumber) : max, 0) + 1;
      revision.baseVersionId = `version-${source.designId}-${versionNumber}-${Date.now()}`;
      versions = [...versions, {
        ...source,
        id: revision.baseVersionId,
        versionNumber,
        parentVersionId: existingDesign.currentVersionId,
        source: "restore",
        restoredFromVersionId: source.id,
        placedUnits: clonePlacements(revision.placedUnits),
        analysisState: revision.analysisState,
        createdAt: revision.createdAt,
        schemaVersion: DESIGN_SCHEMA_VERSION
      }];
    }
    const designs = existingDesign
      ? envelope.designs.map((design) => design.id === existingDesign.id ? {
        ...design,
        currentVersionId: source ? revision.baseVersionId ?? design.currentVersionId : design.currentVersionId,
        currentWorkingRevisionId: revision.id,
        nextInstanceNumberBySpaceUnitId: { ...reconciled.nextCounter },
        updatedAt: revision.createdAt
      } : design)
      : envelope.designs;
    const draftInstanceAllocators: DraftInstanceAllocator[] = existingDesign
      ? envelope.draftInstanceAllocators
      : [...envelope.draftInstanceAllocators.filter((allocator) => !(allocator.projectId === input.projectId && allocator.draftId === draftId)), { projectId: input.projectId, draftId, nextInstanceNumberBySpaceUnitId: { ...reconciled.nextCounter }, updatedAt: revision.createdAt }];
    const persistedCandidate = input.candidate ? synchronizeAcceptedCandidateNumbers(input.candidate, reconciled.placedUnits) : undefined;
    const candidates = persistedCandidate
      ? envelope.candidates.some((candidate) => candidate.id === persistedCandidate.id)
        ? envelope.candidates.map((candidate) => candidate.id === persistedCandidate.id ? persistedCandidate : candidate)
        : [...envelope.candidates, persistedCandidate]
      : envelope.candidates;
    this.writeEnvelope({ ...envelope, designs, versions, workingRevisions: [...envelope.workingRevisions, revision], draftInstanceAllocators, candidates });
    return { revision, candidate: persistedCandidate, nextInstanceNumberBySpaceUnitId: reconciled.nextCounter };
  }
  saveWorkingRevision(input: Omit<WorkingLayoutRevision, "id" | "revisionNumber" | "createdAt"> & { createdAt?: string }) {
    const existingDesign = input.designId ? this.getDesignRecord(input.designId) : undefined;
    const existingDraft = this.getDraftInstanceAllocator(input.projectId, input.designId ?? input.projectId);
    const revision: Omit<WorkingLayoutRevision, "revisionNumber"> = {
      ...input,
      id: `revision-${input.projectId}-${input.designId ?? "draft"}-${Date.now()}-${Math.round(Math.random() * 10000)}`,
      createdAt: input.createdAt ?? new Date().toISOString()
    };
    return this.commitWorkingLayout({
      projectId: input.projectId,
      designId: input.designId,
      expectedRevisionId: this.getLatestWorkingRevision(input.projectId, input.designId)?.id,
      revision,
      nextInstanceNumberBySpaceUnitId: input.instanceNumberSnapshot ?? existingDesign?.nextInstanceNumberBySpaceUnitId ?? existingDraft?.nextInstanceNumberBySpaceUnitId ?? {},
      draftId: input.designId ?? input.projectId
    }).revision;
  }

  getLatestWorkingRevision(projectId: string, designId?: string) {
    const revisions = this.readEnvelope().workingRevisions;
    const revision = designId === undefined
      ? [...revisions].reverse().find((item) => item.projectId === projectId)
      : revisions
        .filter((item) => item.projectId === projectId && item.designId === designId)
        .sort((left, right) => right.revisionNumber - left.revisionNumber)[0];
    return revision ? { ...revision, placedUnits: clonePlacements(revision.placedUnits), instanceNumberSnapshot: revision.instanceNumberSnapshot ? { ...revision.instanceNumberSnapshot } : undefined, analysisState: cloneAnalysisState(revision.analysisState ?? LEGACY_ANALYSIS_STATE_V1_1) } : undefined;
  }

  getDraftInstanceAllocator(projectId: string, draftId = projectId) {
    const allocator = this.readEnvelope().draftInstanceAllocators.find((item) => item.projectId === projectId && item.draftId === draftId);
    return allocator ? { ...allocator, nextInstanceNumberBySpaceUnitId: { ...allocator.nextInstanceNumberBySpaceUnitId } } : undefined;
  }

  saveCandidate(candidate: CandidateLayout) {
    const envelope = this.readEnvelope();
    const exists = envelope.candidates.some((item) => item.id === candidate.id);
    this.writeEnvelope({
      ...envelope,
      candidates: exists
        ? envelope.candidates.map((item) => item.id === candidate.id ? candidate : item)
        : [...envelope.candidates, candidate]
    });
    return candidate;
  }

  compareAndSwapCandidate(input: {
    candidateId: string;
    expectedUpdatedAt: string;
    expectedBaseRevisionId: string;
    expectedBaseContextFingerprint?: string;
    candidate: CandidateLayout;
  }) {
    const envelope = this.readEnvelope();
    const current = envelope.candidates.find((candidate) => candidate.id === input.candidateId);
    if (!current
      || current.updatedAt !== input.expectedUpdatedAt
      || current.baseRevisionId !== input.expectedBaseRevisionId
      || current.baseContextFingerprint !== input.expectedBaseContextFingerprint) {
      throw new DesignRevisionConflictError("The candidate changed before its remaining options were refreshed.");
    }
    this.writeEnvelope({
      ...envelope,
      candidates: envelope.candidates.map((candidate) => candidate.id === input.candidateId ? input.candidate : candidate)
    });
    return input.candidate;
  }

  replaceActiveCandidate(input: {
    currentCandidateId: string;
    expectedUpdatedAt: string;
    expectedBaseRevisionId?: string;
    expectedBaseContextFingerprint?: string;
    nextCandidate: CandidateLayout;
  }) {
    const envelope = this.readEnvelope();
    const current = envelope.candidates.find((candidate) => candidate.id === input.currentCandidateId);
    if (!current
      || current.updatedAt !== input.expectedUpdatedAt
      || (input.expectedBaseRevisionId !== undefined && current.baseRevisionId !== input.expectedBaseRevisionId)
      || (input.expectedBaseContextFingerprint !== undefined && current.baseContextFingerprint !== input.expectedBaseContextFingerprint)) {
      throw new DesignRevisionConflictError("The candidate changed before replacement.");
    }
    const currentTime = Date.parse(current.updatedAt);
    const nextTime = Date.parse(input.nextCandidate.updatedAt);
    const monotonicTime = Math.max(Date.now(), Number.isFinite(currentTime) ? currentTime + 1 : 0, Number.isFinite(nextTime) ? nextTime : 0);
    const now = new Date(monotonicTime).toISOString();
    const operationStatuses = Object.fromEntries(current.operations.map((item) => {
      const status = current.operationStatuses?.[item.operation.id] ?? item.state ?? "invalid";
      return [item.operation.id, status === "pending" || status === "invalid" ? "rejected" : status];
    })) as CandidateLayout["operationStatuses"];
    const operationStatusReasons = {
      ...current.operationStatusReasons,
      ...Object.fromEntries(current.operations
        .filter((item) => {
          const status = current.operationStatuses?.[item.operation.id] ?? item.state ?? "invalid";
          return status === "pending" || status === "invalid";
        })
        .map((item) => [item.operation.id, "replaced_by_new_plan"]))
    };
    const terminalCurrent: CandidateLayout = { ...current, operationStatuses, operationStatusReasons, status: "completed", updatedAt: now };
    const activeNext: CandidateLayout = { ...input.nextCandidate, updatedAt: now };
    this.writeEnvelope({
      ...envelope,
      candidates: [...envelope.candidates.map((candidate) => candidate.id === current.id ? terminalCurrent : candidate), activeNext]
    });
    return { previous: terminalCurrent, current: activeNext };
  }

  getActiveCandidate(projectId: string, designId?: string) {
    return [...this.readEnvelope().candidates].reverse().find((candidate) =>
      candidate.projectId === projectId
      && candidate.designId === designId
      && ["pending", "partially_accepted"].includes(candidate.status)
      && candidate.operations.some((item) => (candidate.operationStatuses?.[item.operation.id] ?? item.state ?? "invalid") === "pending")
    );
  }
}
