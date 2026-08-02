import { z } from "zod";
import type {
  CandidateLayout,
  Design,
  DesignMigrationDiagnostics,
  DesignStorageEnvelopeV1,
  DesignVersion,
  DesignVersionSource,
  WorkingLayoutRevision
} from "@/domain/design";
import type { DesignActor, SpatialAnalysisState } from "@/domain/design";
import type { DesignLayout, EvaluationResult, PlacedSpaceUnit } from "@/domain/types";
import {
  hydratePlacementInstanceNumbers,
  mergePlacementCounters,
  type PlacementNumberHydrationState
} from "@/engines/placement-code-engine";
import { canDeleteDesign } from "@/domain/design-permissions";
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
  decisionProposalSnapshot: z.unknown().optional(),
  operations: z.array(z.object({
    operation: operationSchema,
    state: z.enum(["pending", "accepted", "rejected", "invalid"]),
    validationStatus: z.enum([
      "valid", "out_of_boundary", "blocked", "collision", "invalid_by_rule",
      "locked", "not_found", "already_exists", "stale_operation", "invalid_transaction"
    ]).optional()
  })),
  status: z.enum(["pending", "partially_accepted", "accepted", "rejected", "stale"]),
  createdAt: z.string(),
  updatedAt: z.string()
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
    analysisState: normalizeAnalysisState(revision.analysisState)
  })) as WorkingLayoutRevision[];
  const candidates = parsed.candidates.map((candidate) => {
    const operationStatuses = Object.fromEntries(candidate.operations.map((entry) => [entry.operation.id, candidate.operationStatuses?.[entry.operation.id] ?? entry.state]));
    return {
      ...candidate,
      ...(candidate.operations.length > 0 || candidate.operationStatuses ? { operationStatuses } : {}),
      operations: candidate.operations.map((entry) => ({ ...entry, state: operationStatuses[entry.operation.id] ?? entry.state, operation: { ...entry.operation } }))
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
  return {
    schemaVersion: DESIGN_SCHEMA_VERSION,
    designs,
    versions,
    workingRevisions,
    candidates,
    pendingCleanup: parsed.pendingCleanup ?? [],
    migration: { ...parsed.migration, issues: [...parsed.migration.issues] }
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

  listDesigns(projectId?: string): DesignLayout[] {
    return this.listDesignRecords(projectId)
      .map((design) => this.toLegacyLayout(design))
      .filter((design): design is DesignLayout => Boolean(design));
  }

  getDesign(designId: string) {
    const design = this.getDesignRecord(designId);
    return design ? this.toLegacyLayout(design) : undefined;
  }

  private toLegacyLayout(design: Design): DesignLayout | undefined {
    const version = this.getVersion(design.currentVersionId);
    if (!version) return undefined;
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
    const currentCounter = {
      ...(existing?.nextInstanceNumberBySpaceUnitId ?? {}),
      ...(design.nextInstanceNumberBySpaceUnitId ?? {})
    };
    const hydrated = hydratePlacementInstanceNumbers(design.placedUnits, { nextBySpaceUnitId: currentCounter });
    const nextCounter = mergePlacementCounters(currentCounter, hydrated.placedUnits);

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
      versions: [...envelope.versions, version]
    });
    return version;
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

  saveWorkingRevision(input: Omit<WorkingLayoutRevision, "id" | "revisionNumber" | "createdAt"> & { createdAt?: string }) {
    const envelope = this.readEnvelope();
    const matching = envelope.workingRevisions.filter((revision) =>
      revision.projectId === input.projectId && revision.designId === input.designId
    );
    const revisionNumber = matching.reduce((max, revision) => Math.max(max, revision.revisionNumber), 0) + 1;
    const revision: WorkingLayoutRevision = {
      ...input,
      id: `revision-${input.projectId}-${input.designId ?? "draft"}-${revisionNumber}-${Date.now()}`,
      revisionNumber,
      placedUnits: clonePlacements(input.placedUnits),
      analysisState: cloneAnalysisState(input.analysisState ?? LEGACY_ANALYSIS_STATE_V1_1),
      createdAt: input.createdAt ?? new Date().toISOString()
    };
    this.writeEnvelope({ ...envelope, workingRevisions: [...envelope.workingRevisions, revision] });
    return revision;
  }

  getLatestWorkingRevision(projectId: string, designId?: string) {
    const revisions = this.readEnvelope().workingRevisions;
    const revision = designId === undefined
      ? [...revisions].reverse().find((item) => item.projectId === projectId)
      : revisions
        .filter((item) => item.projectId === projectId && item.designId === designId)
        .sort((left, right) => right.revisionNumber - left.revisionNumber)[0];
    return revision ? { ...revision, placedUnits: clonePlacements(revision.placedUnits), analysisState: cloneAnalysisState(revision.analysisState ?? LEGACY_ANALYSIS_STATE_V1_1) } : undefined;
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

  getActiveCandidate(projectId: string, designId?: string) {
    return [...this.readEnvelope().candidates].reverse().find((candidate) =>
      candidate.projectId === projectId
      && candidate.designId === designId
      && ["pending", "partially_accepted", "stale"].includes(candidate.status)
    );
  }
}
